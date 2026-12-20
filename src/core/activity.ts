import { activities, live, type Message, type Run } from '../shared'
import { callLog } from './router'

export function involves(e: Message, role: string) {
  return e.from === role || e.to.split(',').includes(role)
}
export function exchangesFor(r: Run, role = '') {
  return r.events.flatMap((e, index) =>
    e.kind === 'message' && (!role || involves(e, role)) ? [{ e, index }] : [],
  )
}

// A peer may be answering a worker on a task owned by somebody else.
// Track the actual dispatch and its job, not the nominal assignee.
export function pendingCalls(r: Run, filter = '') {
  if (!live(r.stage)) return []
  return callLog(r).filter(
    (c) =>
      !c.charge &&
      !c.route?.lost &&
      (!filter || (filter.startsWith('@') ? c.role === filter.slice(1) : c.job === filter)),
  )
}
export const stateName = {
  queued: '等待',
  running: '执行中',
  done: '完成',
  failed: '失败',
  stopped: '停止',
  waiting: '等答复',
  paused: '已暂停',
  delayed: '等重试',
}

export type MemberActivity = {
  id: string
  state: keyof typeof stateName
  model?: string
  family?: string
  since?: number
  retryAt?: number
  operation: string
  description: string
  inFlight: number
  jobs: number
  tokens?: number
  partial: boolean
  messages: number
}

// The projection uses only events actually persisted by the scheduler. A job
// waiting on another member is not itself a running model request.
export function teamActivity(r: Run, now = Date.now()): MemberActivity[] {
  const active = live(r.stage)
  const calls = callLog(r)
  const people = new Set(['leader', ...r.jobs.map((j) => j.role), ...calls.map((c) => c.role)])
  people.delete('reviewer')
  people.add('reviewer')
  const name = (id: string) => r.roles.find((x) => x.id === id)?.name ?? id
  return [...people].map((id): MemberActivity => {
    const mine = calls.filter((c) => c.role === id)
    const pending = active ? mine.filter((c) => !c.charge && !c.route?.lost) : []
    const recent = pending.at(0) ?? mine.at(-1)
    const jobs = r.jobs.filter((j) => j.role === id)
    const doing = jobs.filter((j) => j.state === 'running')
    const waiting = jobs.filter((j) => j.state === 'queued')
    const selected = doing.find((j) => j.id === recent?.job) ?? doing[0] ?? waiting[0] ?? jobs.at(-1)
    const asking = doing
      .map((j) =>
        r.events.findLast(
          (e) => e.job === j.id && (e.exchange === 'question' || e.exchange === 'answer'),
        ),
      )
      .find((e) => e?.exchange === 'question')
    const last = r.events.findLast((e) => e.to === id && (e.waitUntil || e.route))
    const delayed = active && !!last?.waitUntil && last.waitUntil > now
    const action = recent?.route?.activity
    const failed =
      jobs.some((j) => j.state === 'failed') ||
      (r.stage === 'failed' && !!recent?.charge && !recent.charge.ok)
    const blocked = jobs.some((j) => j.state === 'stopped')
    const finished =
      id === 'reviewer'
        ? !!r.result || ['approval', 'done', 'rejected'].includes(r.stage)
        : id === 'leader'
          ? !!r.jobs.length && r.stage !== 'revising'
          : jobs.length
            ? jobs.every((j) => j.state === 'done')
            : !!recent?.charge?.ok
    const state = pending.length
      ? 'running'
      : failed
        ? 'failed'
        : blocked
          ? 'stopped'
          : !active
            ? finished
              ? 'done'
              : 'stopped'
            : !r.paused && delayed
              ? 'delayed'
              : asking
                ? 'waiting'
                : finished
                  ? 'done'
                  : r.paused
                    ? 'paused'
                    : 'queued'
    const question =
      action === 'answer' && recent?.job
        ? r.events.findLast((e) => e.exchange === 'question' && e.job === recent.job && e.to === id)
        : undefined
    const dependencies =
      selected?.deps.filter((dep) => r.jobs.find((j) => j.id === dep)?.state !== 'done') ?? []
    const operation =
      pending.length > 1
        ? pending.length + ' 路并行'
        : state === 'waiting'
          ? '等待 ' + name(asking!.to)
          : state === 'delayed'
            ? '等待重试'
            : state === 'queued' && dependencies.length
              ? '等待 ' + dependencies.join('、')
              : action
                ? activities[action]
                : id === 'leader'
                  ? '制定计划'
                  : id === 'reviewer'
                    ? '独立复核'
                    : '处理任务'
    const description = question
      ? '答复 ' + name(question.from) + ' · ' + question.text
      : state === 'waiting'
        ? operation + ' · ' + asking!.text
        : id === 'reviewer' && r.reviewerFamily
          ? r.reviewerFamily + ' 独立复核'
          : selected?.task || operation
    const measured = mine.filter((c) => c.charge?.input != null || c.charge?.output != null)
    const tokens = measured.length
      ? measured.reduce((n, c) => n + (c.charge!.input ?? 0) + (c.charge!.output ?? 0), 0)
      : undefined
    return {
      id,
      state,
      family: recent?.route?.family,
      model: recent?.route?.model || recent?.model || selected?.model,
      since: pending[0]?.started,
      retryAt: state === 'delayed' ? last?.waitUntil : undefined,
      operation,
      description,
      inFlight: pending.length,
      jobs: jobs.length,
      tokens,
      partial: mine.some((c) => c.charge?.input == null || c.charge?.output == null),
      messages: exchangesFor(r, id).length,
    }
  })
}
