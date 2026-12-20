import { activities, live, type Message, type Run } from '../shared'
import { callLog } from './router'

export function involves(e: Message, role: string) {
  return e.from === role || e.unavailable === role || e.to.split(',').includes(role)
}
export function exchangesFor(r: Run, role = '') {
  return r.events.flatMap((e, index) =>
    e.kind === 'message' && (!role || involves(e, role)) ? [{ e, index }] : [],
  )
}

// Track each directed question independently, including a question nested
// inside an answer. A reply closes only its matching call, never the parent.
export function openQuestions(r: Run) {
  const pending: Message[] = []
  for (const e of r.events) {
    if (e.exchange === 'question') pending.push(e)
    if (e.exchange !== 'answer' && !e.unavailable) continue
    const at = pending.findLastIndex(
      (q) =>
        q.job === e.job &&
        q.to === (e.unavailable ?? e.from) &&
        q.from === e.to &&
        (e.replyTo == null || q.sourceCall === e.replyTo),
    )
    if (at >= 0) pending.splice(at, 1)
  }
  return pending
}

// Render a job's actual inputs as well as its own exchanges. A dependency
// can have several recipients. Never infer a message from a planned edge.
export const allTracks = '@all'
export const reviewTrack = '@review'
export function handoffs(r: Run, id: string) {
  const timeline = r.events.flatMap((e, index) => (e.exchange || e.unavailable ? [{ e, index }] : []))
  if (id === allTracks) return timeline.filter(({ e }) => e.exchange !== 'strategy')
  if (id === reviewTrack)
    return timeline.filter(
      ({ e }) =>
        e.revision ||
        e.exchange === 'feedback' ||
        e.exchange === 'revision' ||
        e.exchange === 'approval' ||
        e.exchange === 'decision' ||
        e.exchange === 'proposal' ||
        (e.exchange === 'handoff' && e.to === 'reviewer'),
    )
  const job = r.jobs.find((j) => j.id === id)
  if (!job) return []
  return timeline.filter(
    ({ e }) =>
      e.job === job.id ||
      (e.exchange === 'handoff' &&
        !!e.job &&
        job.deps.includes(e.job) &&
        e.to.split(',').includes(job.role)),
  )
}

export function relatedMessage(r: Run, e: Message) {
  if (e.replyTo == null || (e.kind !== 'message' && !e.unavailable)) return
  const index = r.events.findIndex(
    (p) => p.kind === 'message' && p.job === e.job && p.sourceCall === e.replyTo,
  )
  if (index !== -1) return { index, e: r.events[index] }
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
  saved: '已暂存',
  paused: '已暂停',
  delayed: '等重试',
  unavailable: '未答复',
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
  focus?: string
  parked?: string
  inFlight: number
  receivedBytes?: number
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
  const open = openQuestions(r)
  const people = new Set([
    'leader',
    ...r.jobs.map((j) => j.role),
    ...calls.map((c) => c.role),
    ...open.flatMap((q) => [q.from, q.to]),
    ...r.events.flatMap((e) => (e.unavailable ? [e.unavailable] : [])),
  ])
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
    const asking = open.findLast((q) => q.from === id)
    const requested = open.findLast((q) => q.to === id)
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
    const missed =
      !asking &&
      !requested &&
      !doing.length &&
      !waiting.length &&
      !!r.events.findLast((e) => e.unavailable === id || (e.route && e.to === id))?.unavailable
    const state = pending.length
      ? 'running'
      : r.stage === 'shelved' && (asking || requested || !finished)
        ? 'saved'
        : failed
          ? 'failed'
          : missed
            ? 'unavailable'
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
                    : requested
                      ? r.paused
                        ? 'paused'
                        : 'queued'
                      : finished
                        ? 'done'
                        : r.paused
                          ? 'paused'
                          : 'queued'
    const question =
      pending.length && action === 'answer'
        ? open.findLast((q) => q.job === recent?.job && q.to === id)
        : requested
    const dependencies =
      selected?.deps.filter((dep) => r.jobs.find((j) => j.id === dep)?.state !== 'done') ?? []
    const operation = missed
      ? '未返回有效答复'
      : pending.length > 1
        ? pending.length + ' 路并行'
        : asking && !pending.length
          ? '等待 ' + name(asking.to)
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
    const description =
      asking && !pending.length
        ? operation + ' · ' + asking.text
        : question
          ? '答复 ' + name(question.from) + ' · ' + question.text
          : id === 'reviewer' && r.reviewerFamily
            ? r.reviewerFamily + ' 独立复核'
            : selected?.task || operation
    // Keep full question text in the larger window and hover details. In the
    // widget the relay already carries the message, so show its endpoints.
    const questionInFocus = !pending.length && asking ? asking : question
    const focus = questionInFocus
      ? [
          !pending.length && asking ? operation : '答复 ' + name(questionInFocus.from),
          questionInFocus.revision
            ? '修订 ' + questionInFocus.revision
            : questionInFocus.job
              ? '任务 ' + questionInFocus.job
              : '',
          questionInFocus.round ? '第' + questionInFocus.round + '轮' : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : undefined
    const parked =
      state === 'saved'
        ? asking
          ? '等 ' + name(asking.to)
          : requested
            ? '待答复'
            : id === 'reviewer'
              ? '待复核'
              : '已暂存'
        : undefined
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
      focus,
      parked,
      inFlight: pending.length,
      receivedBytes: pending.length === 1 ? pending[0].route?.receivedBytes : undefined,
      jobs: jobs.length,
      tokens,
      partial: mine.some((c) => c.charge?.input == null || c.charge?.output == null),
      messages: exchangesFor(r, id).length,
    }
  })
}
