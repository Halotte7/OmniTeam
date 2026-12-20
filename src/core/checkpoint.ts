import { createHash } from 'node:crypto'
import { callLog } from './router'
import {
  callLimit,
  live,
  type Activity,
  type FileEdit,
  type Profile,
  type Project,
  type Recovery,
  type Run,
} from '../shared'

// Persist only validated data alongside its receipt. Never persist raw output,
// a prompt, account material, a working directory handle or a CLI session.
type Step = {
  key: string
  action: Activity
  job?: string
  sequence: number
  path?: string
  data: unknown
}
export type StoredRun = Run & {
  journal?: { scope: string; steps: Step[]; checks?: Record<string, string> }
}

export function fingerprint(value: unknown) {
  return createHash('sha256')
    .update(
      JSON.stringify(value, (_key, item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? Object.fromEntries(
              Object.keys(item)
                .sort()
                .map((key) => [key, item[key]]),
            )
          : item,
      ),
    )
    .digest('hex')
}

export function scope(
  run: Run,
  project: Project,
  input: string,
  profiles: Profile[],
  keys?: Record<string, string>,
) {
  return fingerprint({
    version: 1,
    project: project.id,
    root: project.root,
    input,
    spec: run.spec,
    roles: run.roles,
    profiles,
    generations: profiles.map((p) => keys?.[p.id] ?? ''),
    reviewer: run.reviewerFamily,
  })
}

// Engine parsing adds "before" and author data on some steps. Only the validated
// wire fields are needed to parse and enforce current file rules again.
export function cleanStep(result: unknown) {
  if (!result || typeof result !== 'object' || !('files' in result)) return result
  const { changes: _, files, ...rest } = result as { changes?: unknown; files: FileEdit[] }
  return { ...rest, files: files.map(({ path, content }) => ({ path, content })) }
}

export function savedFiles(r: StoredRun) {
  return (r.journal?.steps ?? []).flatMap(({ data, sequence }) => {
    const files = (data as { files?: FileEdit[] }).files
    return (files || []).map(({ path, content }) => ({ path, content, sequence }))
  })
}

// Only charge elapsed time up to persisted transitions. An unclean shutdown
// cannot tell us when a request ended, so freeze it at the last durable update.
export function trackTime(r: Run, now = Date.now()) {
  const last = r.timing
  const running = live(r.stage) && (!r.paused || callLog(r).some((c) => !c.charge && !c.route?.lost))
  r.timing = {
    at: now,
    running,
    elapsed: last
      ? last.elapsed + (last.running ? Math.max(0, now - last.at) : 0)
      : Math.max(0, now - r.created),
  }
}

export function lastSaved(r: Run) {
  return r.timing?.at ?? r.events?.at(-1)?.at ?? r.ended ?? r.created
}

function awaitingReply(steps: Step[], owner: string, name: (id: string) => string, closed: Set<number>) {
  const stack: string[] = []
  for (const step of steps) {
    const ask = (step.data as { ask?: { to: string } }).ask
    if (ask) {
      if (!closed.has(step.sequence)) stack.push(ask.to)
    } else if (step.action === 'answer') stack.pop()
  }
  if (stack.length) return '待 ' + name(stack.at(-1)!) + ' 答复 ' + name(stack.at(-2) ?? owner)
  if (steps.length && closed.has(steps.at(-1)!.sequence)) return '待 ' + name(owner) + ' 重新判断'
  if (steps.at(-1)?.action === 'answer') return '待 ' + name(owner) + ' 整合答复'
}

// A short local cue from the validated journal, also valid if the process
// exited between recording a reply and publishing the corresponding message.
function resumePoint(r: StoredRun) {
  const steps = r.journal!.steps
  const latest = steps.at(-1)
  const closed = new Set(r.events.flatMap((e) => (e.unavailable && e.replyTo ? [e.replyTo] : [])))
  const name = (id: string) => r.roles.find((role) => role.id === id)?.name ?? id
  if (!latest) return '等待负责人制定计划'
  if (latest.action === 'review')
    return (latest.data as { approved: boolean }).approved ? '审核已通过，待整理交付' : '待处理审核意见'
  if (latest.action === 'revise' || (latest.action === 'answer' && !latest.job)) {
    const afterReview = steps.slice(steps.findLastIndex((s) => s.action === 'review') + 1)
    const point = awaitingReply(afterReview, 'leader', name, closed)
    if (point) return point
    return '已修订，待复核'
  }
  if (latest.action === 'arbitrate' || latest.action === 'discuss') return '继续合并提案并审核'
  for (const job of r.jobs.filter((j) => j.state !== 'done')) {
    const related = steps.filter((s) => s.job === job.id)
    const point = awaitingReply(related, job.role, name, closed)
    if (point) return point
    if (related.at(-1)?.action === 'consult') return '待回复指定问答'
  }
  const queuedDeliveries = r.jobs.filter((j) => {
    if (j.state === 'done') return false
    const ready = steps.findLast((s) => s.job === j.id)
    return (
      ready &&
      ['work', 'clarify', 'reassess'].includes(ready.action) &&
      !(ready.data as { ask?: unknown }).ask
    )
  })
  if (queuedDeliveries.length) {
    const first = queuedDeliveries[0]
    const recipients = r.jobs.filter((j) => j.deps.includes(first.id)).map((j) => name(j.role))
    return (
      name(first.role) +
      ' 的成果已保存，待交给 ' +
      (recipients.length ? [...new Set(recipients)].join('、') : name('reviewer'))
    )
  }
  if (r.jobs.length && r.jobs.every((j) => j.state === 'done')) return '分工已完成，待合并与审核'
  return '接续未完成的分工'
}

export function recovery(r: StoredRun): Recovery | undefined {
  if (!r.journal || r.delivery || !['interrupted', 'failed', 'stopped', 'shelved'].includes(r.stage))
    return
  if (!r.journal.steps.length && r.stage !== 'shelved' && r.stage !== 'interrupted') return
  const remaining = callLimit(r) - r.calls
  const uncertain =
    r.reserved > 1e-8 ||
    callLog(r).some(
      (c) => c.billing === 'api' && c.charge?.actualUsd == null && c.charge?.estimate == null,
    )
  const reviewed = r.journal.steps.some(
    (s) => s.action === 'review' && (s.data as { approved: boolean }).approved,
  )
  const extendBy = !uncertain && remaining === 0 && !reviewed && r.calls < 40 ? 40 - r.calls : undefined
  const reason = uncertain
    ? '有付费调用缺少用量或费用凭据，无法安全续跑。请先核对账单。'
    : remaining <= 0 && !reviewed && !extendBy
      ? '已达到任务调用上限。'
      : undefined
  return {
    extendBy,
    at: lastSaved(r),
    next: resumePoint(r),
    saved: r.journal.steps.length,
    remaining,
    finishedJobs: r.jobs.filter((j) => j.state === 'done').length,
    reason,
  }
}

export function restart(
  saved: StoredRun,
  expected: string,
  additional?: number,
  checks?: Record<string, string>,
): StoredRun {
  const info = recovery(saved)
  if (!info || !saved.journal) throw Error('没有可恢复的进度')
  if (info.reason) throw Error(info.reason)
  if (info.extendBy && additional == null) throw Error('已达到原任务调用上限，请明确选择追加次数')
  if (
    additional != null &&
    (!info.extendBy || !Number.isInteger(additional) || additional < 1 || additional > info.extendBy)
  )
    throw Error('无法按此次数追加授权，单轮调用上限为 40 次')
  if (saved.journal.scope !== expected) {
    const changes = Object.entries(saved.journal.checks ?? {})
      .filter(([field, value]) => checks && checks[field] !== value)
      .map(([field]) => field)
    throw Error(
      (changes.length
        ? changes.join('、') + '已变化，原授权无法复用。'
        : '文件、记忆、角色或模型授权已变化。') + '请恢复原设置或复用任务。',
    )
  }
  const r = structuredClone(saved)
  if (additional) r.additionalCalls = (r.additionalCalls ?? 0) + additional
  for (const call of callLog(r)) if (!call.charge && call.route) call.route.lost = true
  for (const job of r.jobs)
    if (job.state !== 'done') {
      job.state = 'queued'
      delete job.ended
      delete job.started
    }
  r.timing = {
    at: Date.now(),
    running: false,
    elapsed: saved.timing?.elapsed ?? Math.max(0, lastSaved(saved) - saved.created),
  }
  delete r.shelving
  delete r.ended
  delete r.error
  delete r.recovery
  delete r.revision
  delete r.commit
  delete r.memory
  r.restarts = (r.restarts ?? 0) + 1
  r.changes = []
  r.result = ''
  r.stage = r.jobs.length ? 'working' : 'planning'
  r.paused = false
  return r
}

// Final output, editable drafts and the private journal have different scopes.
// Never send a journal to a renderer, including the main window.
export function publicRun(r: StoredRun) {
  const { journal: _, ...visible } = r
  return { ...visible, recovery: recovery(r) }
}
