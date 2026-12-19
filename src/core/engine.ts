import { createHash, randomUUID } from 'node:crypto'
import {
  live,
  eligibleRoles,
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
  type Change,
  type Stage,
  type Stats,
  type Level,
  type FileEdit,
  type Charge,
  type Receipt,
} from '../shared'
import { choose, record, totals, complexity, estimate, ConnectionBlocked } from './router'
import { applyChanges, checkPath, checkText, proposals, safeAuto, snapshot } from './files'
import { Workspace } from './workspace'
import {
  answer,
  context,
  decode,
  deliverables,
  draft,
  planner,
  prompt,
  review,
  validatePlan,
  writing,
} from './protocol'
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
  save: (r: Run) => void
  git?: boolean
  expectedContext?: string
}

// Derive the local preview and the actual provider context from exactly the same
// representation. Recheck in the constructor, then run only from its memory copy.
function sharedInput(project: Project, spec: RequestSpec) {
  checkText(spec.goal)
  if (spec.reference) checkText(spec.reference.text)
  const memory = spec.useMemory ? checkText(project.memory) : ''
  const source = snapshot(project.root, spec.selected)
  const ctx = context({ spec }, memory, source)
  const digest = createHash('sha256')
    .update(JSON.stringify([project.id, ctx]))
    .digest('hex')
  return { ctx, source, memory, digest }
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
  readonly run: Run
  private ctrl = new AbortController()
  private cancelled = false
  private waiting = new Set<() => void>()
  private source: Map<string, string>
  private ctx: string
  private ws!: Workspace
  private drafts = new Map<string, Change[]>()
  private blocked = new Set<string>()
  private roles: Role[]
  private team: Role[]
  private maxJobs: number
  private options: Setup
  constructor(opt: Setup) {
    this.options = opt
    const { spec, project, profiles, roles } = opt
    if (spec.localOnly && profiles.some((p) => p.enabled && services[p.provider][1] !== 'local'))
      throw Error('仅限本地的任务不能使用外部服务或订阅工具')
    if (spec.folder) checkPath(spec.folder, true)
    const input = sharedInput(project, spec)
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
    this.maxJobs = Math.min(6, spec.calls - 2)
    this.run = {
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
  }
  private role(id: string) {
    const r = this.roles.find((r) => r.id === id)
    if (!r) throw Error('未找到 ' + id + ' 可用的模型，请检查能力标签、锁定模型和 API 预算')
    return r
  }
  private save() {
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
  ) {
    this.run.events.push({ at: Date.now(), kind, from, to, text, job, charge, route })
    this.save()
  }
  private stage(stage: Stage) {
    this.run.stage = stage
    this.save()
  }
  pause() {
    if (!live(this.run.stage) || this.run.paused) return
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
  }
  private async ask<T>(
    role: Role,
    level: Level,
    instruction: string,
    extra: unknown,
    parse: (v: unknown) => T,
    shape: Record<string, unknown>,
    job?: Job,
  ) {
    const { run } = this,
      { profiles, stats, invoke } = this.options
    const excluded = new Set<string>()
    let last = ''
    for (let n = 0; n < 3; n++) {
      await this.gate()
      if (run.calls >= run.spec.calls) throw Error('已达到调用次数上限。' + last)
      const text = prompt(
        role,
        this.ctx,
        instruction + (last ? '\nPrevious attempt failed. Correct this problem: ' + last : ''),
        extra,
      )
      if (text.length > 95000) throw Error('共享上下文过大，请缩小任务或文件范围')
      const free = run.spec.budget - totals(run).spent - run.reserved
      const target = Math.min(3, level + n) as Level
      const pick =
        choose(profiles, stats, role, target, text, free, new Set([...excluded, ...this.blocked])) ??
        choose(profiles, stats, role, target, text, free, this.blocked)
      if (!pick) throw Error('无可用模型，请检查预算、冷却状态或能力配置。' + last)
      const { p, reserve } = pick
      const billing = services[p.provider][1]
      const sequence = ++run.calls
      run.reserved += reserve
      if (job?.role === role.id) job.model = modelName(p)
      this.event(
        'route',
        'system',
        role.id,
        (n ? '重试 · ' : '') + '需求 L' + target + ' → L' + p.tier + ' · ' + modelName(p),
        job?.id,
        undefined,
        { sequence, model: modelName(p), billing, level: target, tier: p.tier, retry: n },
      )
      const start = Date.now()
      let received: Receipt | undefined,
        ok = false
      try {
        received = await invoke(p, text, this.ctrl.signal, shape)
        this.ctrl.signal.throwIfAborted()
        const result = decode(received.text, parse)
        ok = true
        return result
      } catch (e) {
        this.ctrl.signal.throwIfAborted()
        last = describe(e)
        excluded.add(p.id)
        this.event('issue', 'system', role.id, modelName(p) + ' · ' + last, job?.id)
        if (e instanceof ConnectionBlocked) {
          this.blocked.add(p.id)
          if (!choose(profiles, stats, role, target, text, free, this.blocked)) throw e
        }
      } finally {
        const ms = Date.now() - start
        if (!this.ctrl.signal.aborted) stats[p.id] = record(stats[p.id], ok, ms)
        run.reserved = Math.max(0, run.reserved - reserve)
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
    throw Error(role.name + ' 未能完成：' + last)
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
      team: this.roles.map((r) => r.id),
      upstream: peers.map((j) => ({
        from: j.role,
        summary: j.summary,
        files: this.drafts.get(j.id)?.map(({ path, content }) => ({ path, content })),
      })),
    }
    const parse = (v: unknown) => {
      const d = draft.parse(v)
      if (d.ask) {
        if (d.ask.to === role.id) throw Error('请选择其他成员回答问题')
        this.role(d.ask.to)
      }
      return { ...d, changes: this.edits(d.files, role.id) }
    }
    let d = await this.ask(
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
    if (d.ask) {
      const peer = this.role(d.ask.to)
      this.event('message', role.id, peer.id, d.ask.question, job.id)
      const a = await this.ask(
        peer,
        1,
        'Answer the colleague directly. Return a JSON object with one string field message containing your answer.',
        { from: role.name, question: d.ask.question, task: job.task },
        (v) => answer.parse(v),
        answerShape,
        job,
      )
      this.event('message', peer.id, role.id, a.message, job.id)
      d = await this.ask(
        role,
        job.level,
        writing(this.run, true),
        { ...data, question: d.ask.question, response: a.message },
        parse,
        draftShape(this.run.spec.allowFiles),
        job,
      )
    }
    await this.gate()
    this.drafts.set(job.id, d.changes)
    if (d.changes.length) await this.ws.draft(d.changes)
    await this.gate()
    job.summary = d.message
    job.ended = Date.now()
    job.state = 'done'
    const recipients = this.run.jobs.filter((j) => j.deps.includes(job.id)).map((j) => j.role)
    this.event('message', role.id, recipients.join(',') || 'reviewer', d.message, job.id)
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
              if (this.ctrl.signal.aborted) {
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
      this.halt()
      throw failure ?? e
    } finally {
      // Receipts and reservations must settle before the database can close.
      await Promise.allSettled(running)
    }
  }
  private async merge() {
    const groups = new Map<string, Change[]>()
    for (const d of this.drafts.values())
      for (const c of d) {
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
      this.event(
        'status',
        'system',
        arbiter.id,
        '发现 ' + path + ' 的 ' + group.length + ' 份不同提案，提交仲裁',
      )
      const candidates = group.map(({ content, author }) => ({ content, author }))
      let advice = ''
      if (this.run.spec.calls - this.run.calls >= 3) {
        const owner = this.role(group[0].author)
        advice = (
          await this.ask(
            owner,
            2,
            'Consider the other author’s alternative and suggest a compromise. Return the tradeoff and recommendation in the JSON string field message.',
            { path, candidates },
            (v) => answer.parse(v),
            answerShape,
          )
        ).message
        this.event('message', owner.id, arbiter.id, advice)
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
      this.event('message', arbiter.id, 'reviewer', decision.message)
      this.run.changes.push(...decision.files)
    }
  }
  private async inspect() {
    const { run } = this
    let amendment = ''
    for (let i = 0; i <= 2; i++) {
      this.stage('reviewing')
      const data = deliverables(run.jobs, run.changes)
      const verdict = await this.ask(
        this.role('reviewer'),
        Math.max(2, complexity(run.spec.goal)) as Level,
        'Independently verify the final proposals against the original goal. Check concrete defects. If requested files are absent or incomplete, reject. If approved, give the user a complete final answer, including limitations. Memory should be a concise project fact, not instructions. Required JSON fields: approved (boolean), feedback (string, state exactly what you verified and cite file names or report details), delivery (string, give specific results to the user), memory (string, empty if unnecessary), mustChange (array of file paths that must be edited or created to correct defects, [] when approved or when no edits are needed).',
        { ...data, amendment },
        (v) => {
          const decision = review.parse(v)
          if (decision.approved && decision.mustChange.length) throw Error('审核通过时不得要求修订文件')
          for (const path of decision.mustChange) checkPath(path)
          return decision
        },
        reviewShape,
      )
      this.event('message', 'reviewer', verdict.approved ? 'user' : 'leader', verdict.feedback)
      if (verdict.approved) {
        run.result = verdict.delivery.trim() || verdict.feedback
        run.memory = verdict.memory
        return
      }
      if (i === 2) throw Error('两轮修订后仍未通过审核，未写入项目')
      run.revision = i + 1
      this.stage('revising')
      const repair = await this.ask(
        this.role('leader'),
        3,
        'Fix the specific review findings and synthesize the team reports. Return the complete revised set of files, including unchanged proposals to keep. ' +
          writing(run, true),
        { ...data, amendment, feedback: verdict.feedback, mustChange: verdict.mustChange },
        (v) => {
          const d = draft.parse(v)
          const files = this.edits(d.files, 'leader')
          for (const path of verdict.mustChange) {
            const file = files.find((f) => f.path === path)
            if (!file || file.content === run.changes.find((f) => f.path === path)?.content)
              throw Error('未修改 ' + path + ' 的实际内容。请按审核意见修改完整文件。')
          }
          return { message: d.message, files }
        },
        draftShape(run.spec.allowFiles),
      )
      run.changes = repair.files
      amendment = repair.message
      if (repair.files.length) await this.ws.draft(repair.files)
      this.event('message', 'leader', 'reviewer', amendment)
    }
  }
  async start() {
    const { run } = this,
      { base, project, git } = this.options
    this.save()
    try {
      await this.gate()
      this.ws = await Workspace.create(base, run.id, this.source, git, this.ctrl.signal)
      await this.gate()
      this.event(
        'status',
        'system',
        'user',
        this.ws.versioned ? '已创建私有 Git 快照' : '未检测到 Git，使用独立目录',
      )
      const plan = await this.ask(
        this.role('leader'),
        complexity(run.spec.goal),
        planner(this.team, this.maxJobs),
        {
          team: this.team.map(({ id, duty }) => ({ id, duty })),
          allowFiles: run.spec.allowFiles,
          folder: run.spec.folder,
        },
        (v) => validatePlan(v, this.team, this.maxJobs),
        planShape(this.team, this.maxJobs),
      )
      run.jobs = plan.jobs.map((j) => ({ ...j, state: 'queued' }))
      this.event('message', 'leader', 'team', plan.strategy)
      for (const j of run.jobs) this.event('message', 'leader', j.role, j.task, j.id)
      this.stage('working')
      await this.schedule()
      await this.merge()
      await this.inspect()
      await this.gate()
      run.commit = await this.ws.finish(run.changes)
      await this.gate()
      if (run.changes.length) {
        if (run.spec.mode === 'auto' && safeAuto(run.changes)) {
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
      this.halt()
      run.stage = stopped ? 'stopped' : 'failed'
      if (!stopped) run.error = describe(e)
      for (const j of run.jobs) if (j.state === 'running' || j.state === 'queued') j.state = 'stopped'
      this.event('issue', 'system', 'user', run.error || '已停止，未投递文件')
    } finally {
      run.paused = false
      if (run.stage !== 'approval') run.ended = Date.now()
      this.save()
    }
    return run
  }
}
