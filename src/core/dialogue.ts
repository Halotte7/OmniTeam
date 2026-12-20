import { callLimit, type Job, type Message, type Role, type Run } from '../shared'
import { callLog } from './router'
import type { StoredRun } from './checkpoint'
import { checkText } from './files'
import { draft, writing } from './protocol'

export class NoPeerReply extends Error {}

// Planning, one final reply per job and review have first claim. Each accepted
// question adds two calls, including a follow-up asked by the respondent.
// Reserve the same pair for any concurrent dispatch offering a question.
// Compute from durable steps, not message count: a crash can separate them.
export function canDiscuss(r: StoredRun, pending = 0, additional = 2) {
  // Revisions run sequentially. Reserve this request, a new answer, each
  // suspended answer on the stack, the final revision and a fresh review.
  if (r.stage === 'revising') return callLimit(r) - r.calls >= 2 + pending + additional
  const extra = callLimit(r) - r.jobs.length - 2
  // A closed unanswered question consumes its request and actual failed
  // attempts, but no longer reserves a successful answer.
  let needed = -r.events.filter((e) => e.unavailable && e.job).length
  for (const step of r.journal?.steps ?? [])
    if (step.job && (step.data as { ask?: unknown }).ask) needed += 2
  for (const call of callLog(r)) {
    if (call.route?.lost || call.charge?.ok === false) needed++
    else if (!call.charge && call.route?.mayAsk) needed += 2
  }
  return extra >= needed + additional
}

export function planningAdvice(run: Run) {
  if (run.spec.dialogueRounds == null || run.spec.consultation) return ''
  const files =
    ' Each job should have a boolean writesFiles. Set it to false for checks, advice and all jobs when files are disabled. Only the actual author of a requested file should set it to true.'
  if (!run.spec.dialogueRounds || run.spec.calls < 5) return files
  return (
    files +
    ' Each worker can independently ask specialists in the candidate team, follow up or seek a second opinion while executing, even if the specialist has no assigned job. For a single deliverable prefer one accountable author when the supporting work consists of clarifications. Put the disputed facts and acceptance criteria in their task. Let the worker choose whom to consult and when. Do not make separate jobs just to ask or answer questions. Still schedule distinct deliverables and independent work in parallel and respect any explicitly required roles.'
  )
}

export const openAdvice =
  ' You may finish directly when evidence suffices. For unresolved checks required by the goal or if a specific uncertainty, disagreement or tradeoff could materially change your conclusion, consult the best qualified member by duty before committing. You decide when and whom. To consult, set message to the brief public blocker, files to [], and add ask with to (one other listed id) and question (one precise question, include the relevant evidence). Wait for the real answer. You can ask a follow-up or another specialist when justified. Do not repeat a question, invent replies or ask just to fill a round.'
export const closeAdvice =
  ' Conclude now without ask. If something is unresolved, report the gap and a conservative assumption.'

type Entry = Pick<Message, 'from' | 'to' | 'text' | 'blocker'> & {
  round: number
  exchange: 'question' | 'answer' | 'unavailable'
  unavailable?: string
}
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')

// A bounded stack lets a respondent check evidence with a third specialist or
// ask the original worker for clarification. Only the owner submits a draft.
// The stack is replayed locally from validated checkpoint replies on restart.
export class Dialogue {
  private history: Entry[] = []
  private pending: (Entry & { call: number })[] = []
  private missing = new Set<string>()
  private count = 0
  private previous?: number
  private roster
  constructor(
    private run: Run,
    private job: Job | undefined,
    roles: Role[],
    private repair?: string,
  ) {
    this.roster = roles
      .filter((r) => r.id !== 'reviewer')
      .map(({ id, name, skill, duty }) => ({ id, name, skill, duty: duty.slice(0, 260) }))
  }
  get owner() {
    return this.job?.role ?? 'leader'
  }
  turn() {
    const target = this.pending.at(-1)
    const actor = target?.to ?? this.owner
    const available = this.roster.filter((r) => !this.missing.has(r.id))
    const reroute = this.history.at(-1)?.exchange === 'unavailable'
    const peers =
      this.count < this.run.spec.dialogueRounds!
        ? available.map((r) => r.id).filter((id) => id !== actor)
        : []
    const instruction = target
      ? 'Answer the colleague directly. Do not repeat the question. Give a verifiable result or explicitly state what evidence is missing. Use project evidence and previous answers. Give a concrete answer and any limitations in one or two sentences in JSON field message. Return files: []. Do not write the deliverable.'
      : (this.repair ??
        writing(this.run, true, this.job?.writesFiles !== false) +
          ' You own the assigned job only. Return files: [] for a supporting check. Keep message concise (one or two sentences). Consider the actual discussion and upstream work. Resolve disagreements with evidence and note remaining uncertainty.')
    return {
      actor,
      peers,
      instruction:
        instruction +
        (reroute
          ? ' No verified answer was received. Never attribute a conclusion to an unavailable member. Decide if another listed colleague can resolve the gap, or report the limitation with your own evidence.'
          : ''),
      questionCall: target?.call,
      pending: this.pending.length,
      action: target
        ? ('answer' as const)
        : this.repair
          ? ('revise' as const)
          : reroute
            ? ('reassess' as const)
            : this.count
              ? ('clarify' as const)
              : ('work' as const),
      data: {
        specialists: available,
        discussion: this.history.slice(),
        from: target?.from,
        question: target?.text,
        round: target?.round,
        owner: this.owner,
      },
      parse: (value: unknown) => {
        const result = draft.parse(value)
        const { ask, files, message } = result
        if (this.job?.writesFiles === false && files.length)
          throw Error('仅限本项核对，请返回空 files 和简短结论。')
        if (ask) {
          if (ask.to === actor || !peers.includes(ask.to))
            throw Error('只能咨询其他获授权的成员，独立审核员不参与起草。请直接完成或更换对象。')
          const normalized = normalize(checkText(ask.question))
          if (
            !normalized ||
            this.history.some(
              (e) =>
                e.exchange === 'question' && !this.missing.has(e.to) && normalized === normalize(e.text),
            )
          )
            throw Error('请勿重复已有问题。利用现有答复作出判断，说明仍未解决的限制。')
          if (ask.question.length > 1600 || message.length > 600)
            throw Error('提问请限制在 1600 字以内，待核实事项限制在 600 字以内。')
        }
        if (target || ask) {
          checkText(message)
          if (target && !ask && (!normalize(message) || normalize(message) === normalize(target.text)))
            throw Error('答复重复了原题或缺少内容。请直接给出核对结果、依据或缺失信息，不要复述问题。')
          if (files.length) throw Error('讨论期间不能提交文件，请设置 files 为 []。')
          if (message.length > 2400) throw Error('讨论回复请限制在 2400 字以内。')
        }
        return result
      },
    }
  }
  noReply() {
    const q = this.pending.pop()
    if (!q) throw Error('找不到待答复问题')
    this.missing.add(q.to)
    // Do not generate or attribute a message to a model that never answered.
    const name = (id: string) => this.roster.find((r) => r.id === id)?.name ?? id
    const text = name(q.to) + ' 未返回有效答复，交回 ' + name(q.from) + ' 重新判断。'
    const entry = { from: 'system', to: q.from, round: q.round, unavailable: q.to, text }
    this.history.push({ ...entry, exchange: 'unavailable' })
    this.previous = q.call
    return { ...entry, replyTo: q.call }
  }
  advance(d: ReturnType<typeof draft.parse>, call: number) {
    const target = this.pending.at(-1)
    const from = target?.to ?? this.owner
    const previous = this.previous
    this.previous = call
    let entry: Entry & { exchange: 'question' | 'answer' }
    if (d.ask) {
      entry = {
        exchange: 'question',
        round: ++this.count,
        from,
        to: d.ask.to,
        text: d.ask.question,
        blocker: d.message,
      }
      this.pending.push({ ...entry, call })
    } else if (target) {
      this.pending.pop()
      entry = { exchange: 'answer', round: target.round, from, to: target.from, text: d.message }
    } else return
    this.history.push(entry)
    return { ...entry, replyTo: d.ask ? previous : target!.call }
  }
}

// Review receives the same ordered evidence regardless of interleaving.
// Avoid carrying the entire dialogue when reviewing many parallel jobs.
export function reviewEvidence(r: Run) {
  const entries = r.events.filter(
    (e) => e.round && (e.exchange === 'question' || e.exchange === 'answer' || e.unavailable),
  )
  const excerpt = (s: string) => (s.length > 300 ? s.slice(0, 300) + '…' : s)
  // When replaying an earlier review, later repair conversations already
  // exist in the journal but were not part of that reviewer's input.
  const discussion = [
    ...r.jobs.flatMap((j) => entries.filter((e) => e.job === j.id)),
    ...entries.filter((e) => e.revision && e.revision <= (r.revision ?? 0)),
  ].map((e) => ({
    ...(e.job ? { job: e.job } : { revision: e.revision }),
    round: e.round,
    from: e.from,
    to: e.to,
    ...(e.unavailable ? { unavailable: e.unavailable } : { [e.exchange!]: excerpt(e.text) }),
  }))
  const resolutions =
    r.spec.dialogueRounds != null && !r.spec.consultation
      ? r.events.flatMap((e) =>
          e.exchange === 'decision' ? [{ from: e.from, decision: excerpt(e.text) }] : [],
        )
      : []
  return {
    ...(discussion.length ? { discussion } : {}),
    ...(resolutions.length ? { resolutions } : {}),
  }
}
