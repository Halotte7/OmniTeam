import {
  isWorker,
  maxAssignments,
  type Profile,
  type RequestSpec,
  type SharedPreview,
  type Role,
  type Stats,
} from '../shared'
import { context, planner, prompt } from './protocol'
import { choose, complexity, reservation } from './router'
import { withinBoundary } from './team'

function planningAdvice(spec: RequestSpec) {
  if (spec.dialogueRounds == null || spec.consultation) return ''
  const files =
    ' Each job should have a boolean writesFiles. Set it to false for checks, advice and all jobs when files are disabled. Only the actual author of a requested file should set it to true.'
  if (!spec.dialogueRounds || spec.calls < 5) return files
  return (
    files +
    ' Each worker can independently ask specialists in the candidate team, follow up or seek a second opinion while executing, even if the specialist has no assigned job. For a single deliverable prefer one accountable author when the supporting work consists of clarifications. Put the disputed facts and acceptance criteria in their task. Let the worker choose whom to consult and when. Do not make separate jobs just to ask or answer questions. Still schedule distinct deliverables and independent work in parallel and respect any explicitly required roles.'
  )
}

// The preview and the live engine must construct the same first request,
// including the exact ordering of the team, shared files and dialogue advice.
export function planRequest(team: Role[], spec: RequestSpec) {
  return {
    instruction:
      planner(team, maxAssignments(spec.calls, !!spec.consultation), spec.includeAll) +
      planningAdvice(spec),
    extra: {
      team: team.map(({ id, duty }) => ({ id, duty })),
      allowFiles: spec.allowFiles,
      folder: spec.folder,
    },
  }
}
export function forecastPlan(
  spec: RequestSpec,
  view: SharedPreview,
  roles: Role[],
  profiles: Profile[],
  stats: Record<string, Stats>,
  reviewerFamily?: string,
) {
  const leader = roles.find((r) => r.id === 'leader')
  const reviewer = roles.find((r) => r.id === 'reviewer')
  const workers = roles.filter(isWorker)
  if (!leader || !reviewer || !workers.length) return
  const ctx = context({ spec }, view.memory, new Map(view.files.map((f) => [f.path, f.content])))
  const { instruction, extra } = planRequest(workers, spec)
  const text = prompt(leader, ctx, instruction, extra)
  const level = complexity(spec.goal)
  const candidates = profiles.filter((p) => withinBoundary(p, leader, reviewerFamily))
  const first = choose(candidates, stats, leader, level, text, spec.budget, new Set())
  // The first prompt is known. Downstream prompts depend on actual replies.
  // Check only the irreducible shared-context reservation for mandatory steps.
  // No sum: completed calls release their unused holds.
  const downstream = new Map(profiles.map((p) => [p, reservation(p, ctx)]))
  function minimum(role: Role) {
    return Math.min(
      ...profiles
        .filter(
          (p) =>
            p.enabled &&
            (!role.pin || role.pin === p.id) &&
            p.skills.includes(role.skill) &&
            withinBoundary(p, role, reviewerFamily),
        )
        .map((p) => (role.id === 'leader' ? reservation(p, text) : downstream.get(p)!)),
    )
  }
  const required: [string, number][] = [
    [leader.name, minimum(leader)],
    [reviewer.name, minimum(reviewer)],
  ]
  if (spec.includeAll) for (const r of workers) required.push([r.name, minimum(r)])
  else required.push(['执行成员', Math.min(...workers.map(minimum))])
  const short = required.find(([, amount]) => Number.isFinite(amount) && amount > spec.budget + 1e-12)
  return { first, level, short }
}
