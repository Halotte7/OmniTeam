import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import {
  cleanStep,
  fingerprint,
  restart,
  savedFiles,
  scope,
  trackTime,
  type StoredRun,
} from './checkpoint'
import {
  live,
  callLimit,
  eligibleRoles,
  maxAssignments,
  validConsultation,
  assignmentsMatch,
  isWorker,
  modelName,
  services,
  type Profile,
  type Run,
  type Project,
  type RequestSpec,
  type SharedPreview,
  type Role,
  type Job,
  type Message,
  type Activity,
  type Exchange,
  type Change,
  type Stage,
  type Stats,
  type Level,
  type FileEdit,
  type Charge,
  type Receipt,
} from '../shared'
import { family, reviewBoundary, withinBoundary } from './team'
import {
  choose,
  record,
  totals,
  complexity,
  estimate,
  ConnectionBlocked,
  CredentialBlocked,
  RetryLater,
} from './router'
import { moneyText } from './money'
import { applyChanges, checkPath, checkText, proposals, safeAuto, snapshot } from './files'
import { checkDelivery, textRule } from './acceptance'
import { Workspace } from './workspace'
import { selectedMemory } from './memory'
import { freezeMemory } from './retrieval'
import { canDiscuss, closeAdvice, Dialogue, NoPeerReply, openAdvice, reviewEvidence } from './dialogue'
import {
  answer,
  context,
  decode,
  deliverables,
  draft,
  prompt,
  review,
  validatePlan,
  writing,
} from './protocol'
import { planRequest } from './planning'
import { answerShape, draftShape, planShape, reviewShape } from './shapes'
import type { Invoke } from '../providers'

export type Setup = {
  roles: Role[]
  profiles: Profile[]
  project: Project
  spec: RequestSpec
  stats: Record<string, Stats>
  base: string
  invoke: Invoke
  save: (r: StoredRun) => void
  refresh?: () => void
  saved?: StoredRun
  additional?: number
  credentials?: Record<string, string>
  keyGroups?: string[][]
  git?: boolean
  expectedContext?: string
}

// Derive the local preview and the actual provider context from exactly the same
// representation. Recheck in the constructor, then run only from its memory copy.
function sharedInput(project: Project, request: RequestSpec) {
  const spec = freezeMemory(project, request)
  checkText(spec.goal)
  if (spec.reference) checkText(spec.reference.text)
  const memory = selectedMemory(project, spec)
  const source = snapshot(project.root, spec.selected)
  const ctx = context({ spec }, memory, source)
  const digest = createHash('sha256')
    .update(
      JSON.stringify(
        spec.smartMemory && spec.useMemory ? [project.id, ctx, spec.memoryIds] : [project.id, ctx],
      ),
    )
    .digest('hex')
  return { ctx, source, memory, digest, spec }
}
export function previewShared(project: Project, spec: RequestSpec): SharedPreview {
  const { source, memory, digest } = sharedInput(project, spec)
  return { files: Array.from(source, ([path, content]) => ({ path, content })), memory, digest }
}
export function approve(run: Run, project: Project, accept: boolean) {
  if (run.stage !== 'approval' || project.id !== run.projectId) throw Error('审批已过期')
  if (accept) run.delivery = { at: applyChanges(project.root, run.changes), source: 'approval' }
  run.stage = accept ? 'done' : 'rejected'
  run.ended = Date.now()
  run.events.push({
    at: Date.now(),
    kind: 'status',
    from: 'system',
    to: 'user',
    text: accept ? '已批准并写入项目' : '已拒绝，保留提案供查阅',
  })
}
const describe = (e: unknown) => (e instanceof Error ? e.message.slice(0, 300) : '运行出错')
export class Engine {
  readonly run: StoredRun
  private origins = new Map<string, number>()
  private ctrl = new AbortController()
  private cancelled = false
  private defer = new AbortController()
  private waiting = new Set<() => void>()
  private holds = new Map<number, number>()
  private source: Map<string, string>
  private ctx: string
  private ws!: Workspace
  private drafts = new Map<string, Change[]>()
  private blocked = new Set<string>()
  private delayed = new Set<string>()
  private roles: Role[]
  private team: Role[]
  private maxJobs: number
  private transfers = new Map<number, number>()
  // Progress is transient. Project it onto the detached snapshot for the UI,
  // never onto a journal, model input, receipt or the persisted event stream.
  showTransfers(snapshot: Run) {
    if (snapshot.id !== this.run.id || !this.transfers.size) return
    snapshot.events = snapshot.events.map((e) => {
      const bytes = e.route && this.transfers.get(e.route.sequence)
      return bytes && e.route ? { ...e, route: { ...e.route, receivedBytes: bytes } } : e
    })
  }
  private options: Setup
  constructor(opt: Setup) {
    this.options = opt
    const { project, profiles, roles } = opt
    const input = sharedInput(project, opt.spec)
    const { spec } = input
    if (spec.localOnly && profiles.some((p) => p.enabled && services[p.provider][1] !== 'local'))
      throw Error('仅限本地的任务不能使用外部服务或订阅工具')
    if (spec.folder) checkPath(spec.folder, true)
    if (opt.expectedContext !== undefined && input.digest !== opt.expectedContext)
      throw Error('共享内容已变化，尚未发出请求。请重新预览后再确认。')
    this.source = input.source
    this.ctx = input.ctx
    this.roles = eligibleRoles(roles, profiles, spec)
    if (!assignmentsMatch(this.roles, spec))
      throw Error('本轮指定的模型不可用或与角色锁定冲突，请重新核对分工')
    this.team = this.roles.filter(isWorker)
    if (
      spec.workers &&
      (this.team.length !== spec.workers.length ||
        spec.workers.some((id) => !this.team.some((r) => r.id === id)))
    )
      throw Error('本轮选择的角色不可用，请检查角色和模型设置')
    this.role('leader')
    this.role('reviewer')
    if (!this.team.length) throw Error('请启用一个有匹配模型的工作角色')
    if (!validConsultation(spec)) throw Error('指定问答需要两位不同的工作成员，且已选择全员参与')
    this.maxJobs = maxAssignments(spec.calls, !!spec.consultation)
    if (spec.consultation && this.team.length > this.maxJobs)
      throw Error('指定问答需在全员参与的基础上额外预留两次调用')
    if (spec.includeAll && (!spec.workers?.length || this.team.length > this.maxJobs))
      throw Error('全员参与需要明确选择 1 至 6 个工作角色，并为规划和审核预留调用次数')
    const reviewerFamily = spec.independentReview
      ? reviewBoundary(this.roles, profiles, spec)
      : undefined
    if (spec.independentReview && !reviewerFamily)
      throw Error('无法保留独立审核通道。请检查本轮模型、角色锁定和预算。')
    this.run = {
      reviewerFamily,
      id: randomUUID(),
      projectId: project.id,
      created: Date.now(),
      spec,
      stage: 'planning',
      paused: false,
      jobs: [],
      events: [],
      changes: [],
      result: '',
      calls: 0,
      reserved: 0,
      models: profiles.filter((p) => p.enabled).map(modelName),
      authorizedModels: profiles.filter((p) => p.enabled).map((p) => p.id),
      roles: this.roles,
    }
    const signature = scope(this.run, project, input.digest, profiles, opt.credentials)
    if (!opt.saved && opt.additional != null) throw Error('新任务不允许追加续跑授权')
    const checks = {
      项目路径: fingerprint(project.root),
      共享文件: fingerprint([...input.source]),
      共享记忆: fingerprint(input.memory),
      角色分工: fingerprint(this.roles),
      模型配置: fingerprint(profiles),
      密钥授权: fingerprint(profiles.map((p) => opt.credentials?.[p.id] ?? '')),
    }
    if (!opt.saved) this.run.journal = { scope: signature, steps: [], checks }
    else {
      if (opt.saved.projectId !== project.id || fingerprint(opt.saved.spec) !== fingerprint(spec))
        throw Error('原任务与当前授权不匹配')
      this.run = restart(opt.saved, signature, opt.additional, checks)
      // Validate every proposed path, including new files not in the input digest,
      // before opening a fresh workspace or sending any new requests.
      for (const file of savedFiles(this.run)) this.edits([file], 'system')
      for (const j of this.run.jobs.filter((j) => j.state === 'done')) {
        const step = this.run.journal!.steps.findLast(
          (s) =>
            s.job === j.id && (s.action === 'work' || s.action === 'clarify' || s.action === 'reassess'),
        )
        if (!step) throw Error('已完成的子任务缺少记录')
        const d = draft.parse(step.data)
        if (d.ask || d.message !== j.summary) throw Error('子任务交付与保存记录不一致')
        this.drafts.set(j.id, this.edits(d.files, j.role))
      }
    }
  }
  private role(id: string) {
    const r = this.roles.find((r) => r.id === id)
    if (!r) throw Error('未找到 ' + id + ' 可用的模型，请检查能力标签、锁定模型和 API 预算')
    return r
  }
  private save() {
    trackTime(this.run)
    this.options.save(this.run)
  }
  private event(
    kind: Message['kind'],
    from: string,
    to: string,
    text: string,
    job?: string,
    charge?: Charge,
    route?: Message['route'],
    waitUntil?: number,
  ) {
    this.run.events.push({ at: Date.now(), kind, from, to, text, job, charge, route, waitUntil })
    this.save()
  }
  // The sender and job identify the originating request even with simultaneous
  // calls by the same role. Planning assignments all share the plan receipt.
  private send(
    exchange: Exchange,
    from: string,
    to: string,
    text: string,
    job?: string,
    link?: Pick<Message, 'round' | 'replyTo' | 'blocker'>,
  ) {
    const originJob = exchange === 'assignment' ? undefined : job
    const sourceCall = this.origins.get(from + '/' + (originJob ?? ''))
    if (
      this.run.events.some(
        (e) => e.exchange === exchange && e.sourceCall === sourceCall && e.job === job,
      )
    )
      return
    this.run.events.push({
      at: Date.now(),
      kind: 'message',
      exchange,
      from,
      to,
      text,
      job,
      sourceCall,
      revision: this.run.stage === 'revising' ? this.run.revision : undefined,
      ...link,
    })
    this.save()
  }
  private stage(stage: Stage) {
    this.run.stage = stage
    this.save()
  }
  pause() {
    if (!live(this.run.stage) || this.run.paused || this.run.shelving) return
    this.run.paused = true
    this.event('status', 'system', 'user', '已暂停调度，等待在途调用结束')
  }
  resume() {
    if (!this.run.paused) return
    this.run.paused = false
    for (const wake of this.waiting) wake()
    this.waiting.clear()
    this.event('status', 'system', 'user', '已恢复调度')
  }
  // Stop dispatching immediately, but keep the transport alive so that
  // in-flight replies and charges are validated and committed before parking.
  shelve() {
    if (!live(this.run.stage) || this.run.shelving || this.ctrl.signal.aborted) return
    this.run.shelving = true
    this.run.paused = false
    this.defer.abort()
    for (const wake of this.waiting) wake()
    this.waiting.clear()
    this.event('status', 'system', 'user', '已停止派发，正在收齐在途回复并暂存')
  }
  stop() {
    if (!live(this.run.stage) || this.ctrl.signal.aborted) return
    this.cancelled = true
    this.halt()
    this.event('status', 'system', 'user', '已发出停止信号，不再投递改动')
  }
  private halt() {
    this.ctrl.abort()
    for (const wake of this.waiting) wake()
    this.waiting.clear()
    this.run.paused = false
  }
  private async gate() {
    while (this.run.paused && !this.ctrl.signal.aborted)
      await new Promise<void>((r) => this.waiting.add(r))
    this.ctrl.signal.throwIfAborted()
    this.defer.signal.throwIfAborted()
  }
  private async ask<T>(
    role: Role,
    level: Level,
    instruction: string,
    extra: unknown,
    parse: (v: unknown) => T,
    shape: Record<string, unknown>,
    job?: Job,
    activity?: Activity,
    peers?: string[],
    pending = 0,
  ) {
    const { run } = this,
      { stats, invoke } = this.options
    const profiles = this.options.profiles.filter((p) => withinBoundary(p, role, run.reviewerFamily))
    const action =
      activity ??
      (job
        ? 'work'
        : run.stage === 'reviewing'
          ? 'review'
          : run.stage === 'revising'
            ? 'revise'
            : run.stage === 'negotiating'
              ? 'arbitrate'
              : 'plan')
    const key = fingerprint([action, role.id, job?.id, run.revision, instruction, extra])
    const origin = role.id + '/' + (job?.id ?? '')
    const prior = run.journal?.steps.find((s) => s.key === key)
    if (prior) {
      await this.gate()
      this.origins.set(origin, prior.sequence)
      return parse(prior.data)
    }
    // Only optional consultation can be handed back to the asker. Planning,
    // assigned work, fixed consultations and independent review must succeed.
    const adaptiveAnswer = action === 'answer' && peers != null
    const unavailable = (err: Error) => (adaptiveAnswer ? new NoPeerReply(err.message) : err)
    const excluded = new Set<string>()
    let last = ''
    for (let n = 0; n < 3; n++) {
      await this.gate()
      this.defer.signal.throwIfAborted()
      this.ctrl.signal.throwIfAborted()
      if (run.calls >= callLimit(run)) throw Error('已达到调用次数上限。' + last)
      if (adaptiveAnswer && !canDiscuss(run, pending, 0))
        throw new NoPeerReply('保留交付与审核所需的调用')
      const mayAsk = !!peers?.length && canDiscuss(run, pending)
      const guidance = peers ? (mayAsk ? openAdvice : closeAdvice) : ''
      const text = prompt(
        role,
        this.ctx,
        instruction +
          guidance +
          (last ? '\nPrevious attempt failed. Correct this problem: ' + last : ''),
        extra,
      )
      if (text.length > 95000) throw Error('共享上下文过大，请缩小任务或文件范围')
      const free = run.spec.budget - totals(run).spent - run.reserved
      const target = Math.min(3, level + n) as Level
      const pick =
        choose(profiles, stats, role, target, text, free, new Set([...excluded, ...this.blocked])) ??
        choose(profiles, stats, role, target, text, free, this.blocked)
      if (!pick) {
        // Another worker may have reserved nearly all of a small shared budget.
        // Wait for a receipt, then rerun every routing and cancellation guard.
        if (
          this.holds.size &&
          choose(profiles, stats, role, target, text, free + run.reserved, this.blocked)
        ) {
          this.event('status', 'system', role.id, '等待其他成员结算 API 预留金额', job?.id)
          await new Promise<void>((wake) => this.waiting.add(wake))
          n--
          continue
        }
        const now = Date.now()
        const soon = profiles.flatMap((p) => {
          const until = stats[p.id]?.blockedUntil
          return this.delayed.has(p.id) &&
            until > now &&
            until <= now + 90000 &&
            choose([p], stats, role, target, text, free, this.blocked, until)
            ? [until]
            : []
        })
        if (!soon.length) {
          const eligible = profiles.flatMap((p) => {
            const option = choose([p], stats, role, target, text, Infinity, this.blocked, now)
            return option ? [option.reserve] : []
          })
          if (eligible.length) {
            const needed = moneyText(Math.ceil(Math.min(...eligible) * 1e6) / 1e6)
            const left = moneyText(Math.floor(Math.max(0, free) * 1e6) / 1e6)
            throw unavailable(
              Error(
                role.name +
                  ' 的 API 预算不足。本次至少需预留 $' +
                  needed +
                  '，当前可用 $' +
                  left +
                  '。可改用低价模型或调整任务预算。' +
                  last,
              ),
            )
          }
          throw unavailable(
            Error(role.name + ' 暂无可用模型，请检查冷却状态、角色指定和能力设置。' + last),
          )
        }
        const until = Math.min(...soon)
        this.event(
          'status',
          'system',
          role.id,
          '服务繁忙，' + Math.ceil((until - now) / 1000) + ' 秒后重试',
          job?.id,
          undefined,
          undefined,
          until,
        )
        await delay(Math.max(1, until - Date.now()), undefined, {
          signal: AbortSignal.any([this.ctrl.signal, this.defer.signal]),
        })
        n--
        continue
      }
      const { p, reserve } = pick
      const billing = services[p.provider][1]
      const sequence = ++run.calls
      if (reserve > 0) this.holds.set(sequence, reserve)
      run.reserved += reserve
      if (job?.role === role.id) job.model = modelName(p)
      this.event(
        'route',
        'system',
        role.id,
        (n ? '重试 · ' : '') + '需求 L' + target + ' → L' + p.tier + ' · ' + modelName(p),
        job?.id,
        undefined,
        {
          sequence,
          model: modelName(p),
          billing,
          level: target,
          tier: p.tier,
          retry: n,
          activity: action,
          mayAsk: mayAsk || undefined,
          family: family(p.provider),
        },
      )
      const start = Date.now()
      let received: Receipt | undefined,
        retryAt = 0,
        ok = false
      try {
        this.ctrl.signal.throwIfAborted()
        const writes = action !== 'answer' && run.spec.allowFiles && job?.writesFiles !== false
        const namedAuthor =
          action === 'revise' ||
          (job &&
            (job.writesFiles || run.jobs.length === 1) &&
            (action === 'work' || action === 'clarify' || action === 'reassess'))
        const target =
          p.provider === 'ollama' && writes && namedAuthor && !run.spec.consultation
            ? textRule(run.spec)?.path
            : undefined
        const format = mayAsk || target ? draftShape(writes, mayAsk ? peers : undefined, target) : shape
        const brief =
          action === 'answer' ||
          action === 'consult' ||
          action === 'discuss' ||
          (!!peers && job?.writesFiles === false && run.spec.allowFiles)
        let lastUpdate = 0
        const report = (bytes: number) => {
          if (this.ctrl.signal.aborted || !Number.isSafeInteger(bytes) || bytes <= 0) return
          this.transfers.set(sequence, bytes)
          const now = Date.now()
          if (now - lastUpdate < 2000) return
          lastUpdate = now
          this.options.refresh?.()
        }
        received = await invoke(
          p,
          text,
          this.ctrl.signal,
          format,
          run.spec.timeoutMinutes,
          brief,
          p.provider === 'ollama' ? report : undefined,
        )
        this.ctrl.signal.throwIfAborted()
        const result = decode(received.text, (data) => {
          if (peers && !mayAsk && (data as { ask?: unknown } | null)?.ask)
            throw Error('已到讨论或调用上限，请直接总结并说明限制，不再提问。')
          return parse(data)
        })
        this.origins.set(origin, sequence)
        run.journal!.steps.push({
          key,
          action,
          job: job?.id,
          sequence,
          data: cleanStep(result),
          path:
            action === 'discuss' || action === 'arbitrate'
              ? (extra as { path: string }).path
              : undefined,
        })
        ok = true
        return result
      } catch (e) {
        this.ctrl.signal.throwIfAborted()
        last = describe(e)
        excluded.add(p.id)
        this.event('issue', 'system', role.id, modelName(p) + ' · ' + last, job?.id)
        if (e instanceof RetryLater) {
          retryAt = Date.now() + e.waitMs
          this.delayed.add(p.id)
        }
        if (e instanceof ConnectionBlocked) {
          this.blocked.add(p.id)
          if (e instanceof CredentialBlocked) {
            const sameKey = this.options.keyGroups?.find((group) => group.includes(p.id))
            for (const sibling of this.options.profiles) {
              if (
                sameKey?.includes(sibling.id) &&
                sibling.provider === p.provider &&
                sibling.endpoint === p.endpoint
              )
                this.blocked.add(sibling.id)
            }
          }
          if (!choose(profiles, stats, role, target, text, free + run.reserved - reserve, this.blocked))
            throw unavailable(e)
        }
      } finally {
        this.transfers.delete(sequence)
        const ms = Date.now() - start
        if (!this.ctrl.signal.aborted) {
          const updated = record(stats[p.id], ok, ms)
          if (this.delayed.has(p.id))
            updated.blockedUntil = Math.max(
              updated.blockedUntil,
              retryAt,
              stats[p.id]?.blockedUntil ?? 0,
            )
          stats[p.id] = updated
        }
        if (this.holds.delete(sequence)) {
          run.reserved = [...this.holds.values()].reduce((sum, held) => sum + held, 0)
          for (const wake of this.waiting) wake()
          this.waiting.clear()
        }
        const charge: Charge = {
          sequence,
          modelId: p.id,
          billing,
          ok,
          ms,
          reserved: reserve,
          input: received?.input,
          output: received?.output,
          cached: received?.cached,
          actualUsd: billing === 'api' ? received?.actualUsd : undefined,
          estimate: received && estimate(p, received),
        }
        this.event('usage', role.id, 'system', received?.model || modelName(p), job?.id, charge)
      }
    }
    throw unavailable(Error(role.name + ' 未能完成：' + last))
  }
  private edits(files: FileEdit[], author: string) {
    const { spec } = this.run
    if (files.length && !spec.allowFiles) throw Error('只读任务不能生成文件，请返回空 files')
    return proposals(this.options.project.root, spec.folder, this.source, files, author)
  }
  private async work(job: Job) {
    const role = this.role(job.role)
    const peers = this.run.jobs.filter((j) => job.deps.includes(j.id))
    const data = {
      job: job.task,
      team: this.roles.filter((r) => !this.run.reviewerFamily || r.id !== 'reviewer').map((r) => r.id),
      upstream: peers.map((j) => ({
        from: j.role,
        summary: j.summary,
        files: this.drafts.get(j.id)?.map(({ path, content }) => ({ path, content })),
      })),
    }
    const draftResult =
      this.run.spec.dialogueRounds != null && !this.run.spec.consultation
        ? await this.collaborate(job, { job: data.job, upstream: data.upstream })
        : await this.legacyDraft(job, role, data)
    await this.gate()
    this.drafts.set(job.id, draftResult.changes)
    if (draftResult.changes.length) await this.ws.draft(draftResult.changes)
    await this.gate()
    job.summary = draftResult.message
    job.ended = Date.now()
    job.state = 'done'
    const recipients = this.run.jobs.filter((j) => j.deps.includes(job.id)).map((j) => j.role)
    const lastReply = this.run.events.findLast((e) => e.job === job.id && e.exchange === 'answer')
    this.send(
      'handoff',
      role.id,
      [...new Set(recipients)].join(',') || 'reviewer',
      draftResult.message,
      job.id,
      lastReply ? { replyTo: lastReply.sourceCall } : undefined,
    )
  }
  private async collaborate(
    job: Job | undefined,
    data: object,
    repair?: { instruction: string; mustChange: string[] },
  ) {
    const thread = new Dialogue(this.run, job, this.roles, repair?.instruction)
    for (;;) {
      const turn = thread.turn()
      if (
        turn.questionCall &&
        this.run.events.some((e) => e.unavailable === turn.actor && e.replyTo === turn.questionCall)
      ) {
        thread.noReply()
        continue
      }
      const result = await this.ask(
        this.role(turn.actor),
        job?.level ?? 3,
        turn.instruction,
        { ...data, ...turn.data },
        (value) => {
          const d = turn.parse(value)
          const changes = this.edits(d.files, turn.actor)
          if (repair && !d.ask && turn.action === 'revise') this.checkRepair(changes, repair.mustChange)
          return { ...d, changes }
        },
        draftShape(turn.action !== 'answer' && this.run.spec.allowFiles && job?.writesFiles !== false),
        job,
        turn.action,
        turn.peers,
        turn.pending,
      ).catch((err: unknown) => {
        if (
          !(err instanceof NoPeerReply) ||
          this.ctrl.signal.aborted ||
          this.defer.signal.aborted ||
          this.run.events.some(
            (e) =>
              e.charge?.billing === 'api' && e.charge.actualUsd == null && e.charge.estimate == null,
          )
        )
          throw err
        return undefined
      })
      if (!result) {
        this.run.events.push({
          ...thread.noReply(),
          kind: 'issue',
          at: Date.now(),
          job: job?.id,
          revision: job ? undefined : this.run.revision,
        })
        this.save()
        continue
      }
      const call = this.origins.get(turn.actor + '/' + (job?.id ?? ''))!
      const next = thread.advance(result, call)
      if (!next) return result
      const { exchange, from, to, text, ...link } = next
      this.send(exchange, from, to, text, job?.id, link)
    }
  }

  // Keep the 0.4 request shape and checkpoint keys for outstanding tasks and
  // for users who explicitly request a single cross-check from a fixed pair.
  private async legacyDraft(job: Job, role: Role, data: { team: string[] }) {
    const parse = (v: unknown, final = false) => {
      const d = draft.parse(v)
      if (d.ask) {
        if (final) throw Error('已答复，请完成任务，不再提问')
        if (d.ask.to === role.id) throw Error('请选择其他成员回答问题')
        if (!data.team.includes(d.ask.to)) throw Error('请选择本轮可协作的成员，独立审核员不能参与起草')
        this.role(d.ask.to)
      }
      return { ...d, changes: this.edits(d.files, role.id) }
    }
    // An explicitly requested check is one real question and one answer.
    // Only the first planned assignment of that role opens the exchange.
    const pair = this.run.spec.consultation
    const required =
      pair?.from === role.id && this.run.jobs.find((j) => j.role === role.id)?.id === job.id
    let d: ReturnType<typeof parse> | undefined
    let query: ReturnType<typeof parse>['ask']
    if (required) {
      const peer = this.role(pair.to)
      const q = await this.ask(
        role,
        job.level,
        'Ask your colleague ' +
          peer.name +
          ' (' +
          peer.id +
          ') one concrete question that will help verify your deliverable. Ask about a specific constraint, number or design decision. Do not answer or draft yet. Return a JSON object with one string field message containing only the question.',
        { ...data, colleague: peer.id },
        (v) => answer.parse(v),
        answerShape,
        job,
        'consult',
      )
      query = { to: peer.id, question: q.message }
    } else {
      d = await this.ask(
        role,
        job.level,
        writing(this.run),
        data,
        parse,
        draftShape(
          this.run.spec.allowFiles,
          data.team.filter((id) => id !== role.id),
        ),
        job,
      )
      query = d.ask
    }
    if (query) {
      const peer = this.role(query.to)
      this.send('question', role.id, peer.id, query.question, job.id)
      const a = await this.ask(
        peer,
        1,
        'Answer the colleague directly. Return a JSON object with one string field message containing your answer.',
        { from: role.name, question: query.question, task: job.task },
        (v) => answer.parse(v),
        answerShape,
        job,
        'answer',
      )
      this.send('answer', peer.id, role.id, a.message, job.id)
      d = await this.ask(
        role,
        job.level,
        writing(this.run, true),
        { ...data, question: query.question, response: a.message },
        (v) => parse(v, true),
        draftShape(this.run.spec.allowFiles),
        job,
        'clarify',
      )
    }
    if (!d) throw Error('成员未提交完整交付')
    return d
  }
  private async schedule() {
    const { jobs, spec } = this.run
    const running = new Set<Promise<void>>()
    let failure: unknown
    try {
      while (jobs.some((j) => j.state !== 'done')) {
        if (failure) throw failure
        await this.gate()
        const ready = jobs.filter(
          (j) =>
            j.state === 'queued' &&
            j.deps.every((id) => jobs.find((d) => d.id === id)?.state === 'done'),
        )
        for (const j of ready.slice(0, spec.parallel - running.size)) {
          j.started = Date.now()
          j.state = 'running'
          const task = this.work(j)
            .catch((e) => {
              j.ended = Date.now()
              if (this.ctrl.signal.aborted || this.run.shelving) {
                j.state = 'stopped'
                return
              }
              failure = e
              j.state = 'failed'
              this.halt()
            })
            .finally(() => running.delete(task))
          running.add(task)
        }
        if (!running.size) throw Error('任务无法继续，请检查依赖')
        await Promise.race(running)
      }
    } catch (e) {
      if (!this.run.shelving) this.halt()
      throw failure ?? e
    } finally {
      // Receipts and reservations must settle before the database can close.
      await Promise.allSettled(running)
    }
  }
  private async merge() {
    const groups = new Map<string, Change[]>()
    // Deterministic candidate order makes negotiation resumable when concurrent
    // jobs finish in a different order after an interruption.
    for (const j of this.run.jobs)
      for (const c of this.drafts.get(j.id) ?? []) {
        const list = groups.get(c.path.toLowerCase()) ?? []
        if (!list.some((x) => x.content === c.content)) list.push(c)
        groups.set(c.path.toLowerCase(), list)
      }
    for (const group of groups.values()) {
      if (group.length === 1) {
        this.run.changes.push(group[0])
        continue
      }
      this.stage('negotiating')
      const path = group[0].path
      const arbiter =
        this.roles.find((r) => r.id === 'architect' && !group.some((c) => c.author === r.id)) ??
        this.role('leader')
      const decided = this.run.journal?.steps.some((s) => s.action === 'arbitrate' && s.path === path)
      if (!decided)
        this.event(
          'status',
          'system',
          arbiter.id,
          '发现 ' + path + ' 的 ' + group.length + ' 份不同提案，提交仲裁',
        )
      const candidates = group.map(({ content, author }) => ({ content, author }))
      let advice = ''
      if (
        (!decided && callLimit(this.run) - this.run.calls >= 3) ||
        this.run.journal?.steps.some((s) => s.action === 'discuss' && s.path === path)
      ) {
        const owner = this.role(group[0].author)
        advice = (
          await this.ask(
            owner,
            2,
            'Consider the other author’s alternative and suggest a compromise. Return the tradeoff and recommendation in the JSON string field message.',
            { path, candidates },
            (v) => answer.parse(v),
            answerShape,
            undefined,
            'discuss',
          )
        ).message
        this.send('proposal', owner.id, arbiter.id, advice)
      }
      const decision = await this.ask(
        arbiter,
        3,
        'Resolve competing proposals into one complete file for ' +
          path +
          '. ' +
          writing(this.run, true),
        { path, candidates, advice },
        (v) => {
          const d = draft.parse(v)
          if (d.files.length !== 1 || d.files[0].path !== path) throw Error('只允许合并 ' + path)
          return { message: d.message, files: this.edits(d.files, arbiter.id) }
        },
        draftShape(true),
      )
      this.send('decision', arbiter.id, 'reviewer', decision.message)
      this.run.changes.push(...decision.files)
    }
  }
  private checkRepair(changes: Change[], mustChange: string[]) {
    for (const path of mustChange) {
      const file = changes.find((f) => f.path === path)
      if (!file || file.content === this.run.changes.find((f) => f.path === path)?.content)
        throw Error('未修改 ' + path + ' 的实际内容。请按审核意见修改完整文件。')
    }
  }

  private async inspect() {
    const { run } = this
    let amendment = ''
    // Allow a local format correction without taking away the second
    // independent review correction. Replay derives both counts from the
    // original drafts and verdicts, never from future events in the journal.
    let localRepairs = 0
    for (let i = 0; i <= 3; i++) {
      this.stage('reviewing')
      const data = { ...deliverables(run.jobs, run.changes), ...reviewEvidence(run) }
      const issue = checkDelivery(run.spec, run.changes)
      if (
        issue &&
        !run.events.some(
          (e) =>
            e.kind === 'issue' &&
            e.from === 'system' &&
            e.revision === run.revision &&
            e.text === issue.feedback,
        )
      ) {
        run.events.push({
          at: Date.now(),
          kind: 'issue',
          from: 'system',
          to: 'leader',
          text: issue.feedback,
          revision: run.revision,
        })
        this.save()
      }
      const verdict =
        issue ??
        (await this.ask(
          this.role('reviewer'),
          Math.max(2, complexity(run.spec.goal)) as Level,
          'Independently verify the final proposals against the original goal. Check concrete defects. If requested files are absent or incomplete, reject. If approved, give the user a complete final answer, including limitations. Memory should be a concise project fact, not instructions. Required JSON fields: approved (boolean), feedback (string, state exactly what you verified and cite file names or report details), delivery (string, give specific results to the user), memory (string, empty if unnecessary), mustChange (array of file paths that must be edited or created to correct defects, [] when approved or when no edits are needed).',
          { ...data, amendment },
          (v) => {
            const decision = review.parse(v)
            if (decision.approved && decision.mustChange.length)
              throw Error('审核通过时不得要求修订文件')
            for (const path of decision.mustChange) checkPath(path)
            return decision
          },
          reviewShape,
        ))
      if (!issue)
        this.send(
          verdict.approved ? 'approval' : 'feedback',
          'reviewer',
          verdict.approved ? 'user' : 'leader',
          verdict.feedback,
        )
      if (verdict.approved) {
        run.result = verdict.delivery.trim() || verdict.feedback
        run.memory = verdict.memory
        return
      }
      if (i === 3 || (issue ? localRepairs : i - localRepairs) >= 2) {
        delete run.journal
        throw Error((i === 3 ? '三轮修订' : '两轮修订') + '后仍未通过审核，未写入项目')
      }
      if (issue) localRepairs++
      run.revision = i + 1
      this.stage('revising')
      const instruction =
        'Fix the specific review findings and synthesize the team reports. Return the complete revised set of files, including unchanged proposals to keep. ' +
        (localRepairs
          ? 'Recheck the entire file against every project rule, including the explanation. Address any unresolved evidence required by the original goal. '
          : '') +
        writing(run, true)
      const { feedback, mustChange } = verdict
      const repair =
        run.spec.dialogueRounds && !run.spec.consultation
          ? await this.collaborate(
              undefined,
              { ...data, pastDiscussion: data.discussion, amendment, feedback, mustChange },
              {
                instruction:
                  instruction +
                  ' If the review identifies an unresolved disagreement, missing independent check or unanswered question, consult an appropriate specialist for the missing evidence when allowed. Use a second opinion if the original respondent was unhelpful. Do not claim that a check happened without an actual answer.',
                mustChange,
              },
            )
          : await this.ask(
              this.role('leader'),
              3,
              instruction,
              { ...data, amendment, feedback, mustChange },
              (v) => {
                const d = draft.parse(v)
                const changes = this.edits(d.files, 'leader')
                this.checkRepair(changes, mustChange)
                return { message: d.message, changes, files: changes }
              },
              draftShape(run.spec.allowFiles),
            )
      run.changes = repair.changes
      amendment = repair.message
      if (repair.changes.length) await this.ws.draft(repair.changes)
      const last = run.events.findLast((e) => e.revision === run.revision && e.exchange === 'answer')
      this.send(
        'revision',
        'leader',
        'reviewer',
        amendment,
        undefined,
        last ? { replyTo: last.sourceCall } : undefined,
      )
    }
  }
  async start() {
    const { run } = this,
      { base, project, git } = this.options
    this.save()
    try {
      await this.gate()
      this.ws = await Workspace.create(base, run.id, this.source, git, this.ctrl.signal, !!run.restarts)
      if (run.restarts) {
        this.event(
          'status',
          'system',
          'user',
          '已确认续跑，复用 ' +
            run.journal!.steps.length +
            ' 份已校验回复' +
            (this.options.additional
              ? '。本次批准追加 ' +
                this.options.additional +
                ' 次，总上限 ' +
                callLimit(run) +
                ' 次，API 预算不变。'
              : '，沿用已授权上限。'),
        )
        for (const files of this.drafts.values()) if (files.length) await this.ws.draft(files)
      }
      await this.gate()
      this.event(
        'status',
        'system',
        'user',
        this.ws.versioned ? '已创建私有 Git 快照' : '使用独立草稿目录，未生成 Git 历史',
      )
      const request = planRequest(this.team, run.spec)
      const plan = await this.ask(
        this.role('leader'),
        complexity(run.spec.goal),
        request.instruction,
        request.extra,
        (v) =>
          validatePlan(
            v,
            this.team,
            this.maxJobs,
            run.spec.includeAll,
            run.spec.dialogueRounds != null && !run.journal?.steps.some((s) => s.action === 'plan'),
          ),
        planShape(this.team, this.maxJobs, run.spec.dialogueRounds != null && !run.spec.consultation),
      )
      if (!run.jobs.length) run.jobs = plan.jobs.map((j) => ({ ...j, state: 'queued' }))
      this.send('strategy', 'leader', 'team', plan.strategy)
      for (const j of run.jobs) this.send('assignment', 'leader', j.role, j.task, j.id)
      this.stage('working')
      await this.schedule()
      await this.merge()
      await this.inspect()
      await this.gate()
      run.commit = await this.ws.finish(run.changes)
      await this.gate()
      delete run.journal
      if (run.changes.length) {
        if (!run.restarts && run.spec.mode === 'auto' && safeAuto(run.changes)) {
          // A crash during the write must never offer to replay that operation.
          this.save()
          run.delivery = { at: applyChanges(project.root, run.changes), source: 'auto' }
          this.event('status', 'system', 'user', '已自动投递低风险的新文本')
        } else {
          this.stage('approval')
          return run
        }
      }
      this.stage('done')
    } catch (e) {
      const stopped = this.cancelled
      const shelved = !stopped && !!run.shelving && !!run.journal
      this.halt()
      delete run.shelving
      run.stage = stopped ? 'stopped' : shelved ? 'shelved' : 'failed'
      if (!stopped && !shelved) run.error = describe(e)
      for (const j of run.jobs) if (j.state === 'running' || j.state === 'queued') j.state = 'stopped'
      if (shelved) this.event('status', 'system', 'user', '进度已暂存。可关闭应用，稍后核对并继续。')
      else this.event('issue', 'system', 'user', run.error || '已停止，未投递文件')
    } finally {
      run.paused = false
      if (run.stage !== 'approval') run.ended = Date.now()
      this.save()
    }
    return run
  }
}
