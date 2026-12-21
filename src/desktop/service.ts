import { join, basename } from 'node:path'
import { mkdirSync, existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { z } from 'zod'
import { Store } from '../core/store'
import { editMemory } from '../core/memory'
import { fingerprint, publicRun, savedFiles, type StoredRun } from '../core/checkpoint'
import { previewReport, saveReport, saveAnswer, reportDirectory } from '../core/report'
import { Engine, approve, previewShared } from '../core/engine'
import { quickLaunch } from '../core/launch'
import { checkDisk, checkText, inventory, rootPath } from '../core/files'
import { Workspace } from '../core/workspace'
import { providers } from '../providers'
import { binary, command, detect, environment } from '../providers/cli'
import { codexEnvironment, CodexSetupError, codexTestPrompt } from '../providers/codex'
import { readCodexLimits } from '../providers/limits'
import { listLocal, validateEndpoint } from '../providers/http'
import { accountUrl, readAccount, readPrices } from '../providers/discovery'
import { matchPrice, pricedFields, routeName } from '../core/catalog'
import {
  available,
  hasRates,
  authPending,
  checkingCodex,
  codexReady,
  codexSignIn,
  needsSeparateLogin,
  referenceFrom,
  reportScope,
  type CodexTest,
  type CodexLimits,
  validLimits,
  localReady,
  portNumber,
  defaults,
  defaultProfile,
  profileSchema,
  projectName,
  requestSchema,
  roleSchema,
  services,
  type Project,
  type Profile,
  type Snapshot,
  type Stats,
  type Run,
} from '../shared'

let db: Store, base: string
let current: Engine | undefined,
  activeId = '',
  projectId = ''
let projects: Project[] = [],
  profiles: Profile[] = [],
  roles = defaults
let status: Record<string, string> = {},
  stats: Record<string, Stats> = {}
const tests: Record<string, CodexTest> = {}
const limits: Record<string, CodexLimits> = {}
const limitsIssue: Record<string, string> = {}
function forgetConnection(key: string) {
  delete tests[key]
  delete limits[key]
  delete limitsIssue[key]
}
function freshLimits(run?: Run) {
  const visible: Record<string, CodexLimits> = {}
  for (const [key, entry] of Object.entries(limits)) {
    const current = validLimits(entry)
    if (!current) {
      delete limits[key]
      continue
    }
    if (!run || run.events.some((e) => e.charge?.modelId === key && e.charge.billing === 'subscription'))
      visible[key] = current
  }
  return visible
}
const checks = new Map<string, symbol>()

import type { Transport } from '../providers/http'
export interface Platform {
  home: string
  proxy?: string
  transport?: Transport
  notify: () => void
  display: (cmd: string, small: boolean, scale: number) => boolean
  open: () => Promise<string | undefined>
  reveal: (dir: string) => Promise<string>
  encrypt: (s: string) => Promise<Buffer>
  decrypt: (b: Buffer) => Promise<string>
  failure: () => void
  finished: () => void
}
let host: Platform
let focus: Snapshot['focus']
let widget = false,
  concealed = false,
  small = false,
  scale = 1,
  login: { id: string; controller: AbortController } | undefined
const id = z.string().uuid()
const project = () => projects.find((p) => p.id === projectId)!
function notify() {
  host.notify()
}
function save(r: Run) {
  db.atomic(() => {
    db.saveRun(r)
    db.put('stats', stats)
  })
  notify()
}
export function snapshot(panel = false): Snapshot {
  const stored = activeId ? db.run(activeId) : undefined
  const run: Run | undefined = stored ? publicRun(stored) : undefined
  if (run) current?.showTransfers(run)
  const display = { busy: !!current, widget, small, scale, concealed }
  if (panel) {
    // The monitor needs a goal, role names and receipts, never the project paths,
    // selected file bodies, memory, credentials or independent task histories.
    if (run) {
      run.changes = []
      run.spec.selected = []
      run.spec.folder = ''
      delete run.spec.reference
      delete run.spec.memoryIds
      delete run.spec.assignments
      delete run.authorizedModels
      run.memory = undefined
      run.result = ''
      delete run.error
      delete run.recovery
      if (concealed || small) {
        run.spec.goal = ''
        run.jobs = run.jobs.map((j) => ({ ...j, task: '', summary: undefined }))
        run.events = run.events.map((e) => ({ ...e, text: '', blocker: undefined }))
      }
      run.roles = run.roles.map((r) => ({ ...r, duty: '', pin: null }))
    }
    return {
      ...display,
      run,
      projectId: '',
      projects: [],
      profiles: [],
      keys: [],
      stats: {},
      roles: [],
      history: [],
      status: {},
      codexLimits: run ? freshLimits(run) : {},
    }
  }
  return {
    ...display,
    projects: projects.map((p) =>
      p.id === projectId ? p : { id: p.id, name: p.name, root: p.root, memory: '' },
    ),
    projectId,
    focus: focus?.runId === run?.id ? focus : undefined,
    profiles,
    keys: db.keys(),
    keyGroups: db.keyGroups(),
    stats,
    roles,
    run,
    history: db.history(projectId),
    backlog: db.backlogCount(),
    status,
    theme: db.get<'light' | 'dark'>('theme', 'light'),
    autoPrices: db.get<boolean>('autoPrices', true),
    codexTests: tests,
    codexLimits: freshLimits(),
    limitsIssue,
    connecting: login?.id,
  }
}
function idle() {
  if (current) throw Error('请先结束当前任务')
  if (login) throw Error('请先完成或取消连接操作')
}
function selectProject(value: string) {
  focus = undefined
  if (!projects.some((p) => p.id === value)) throw Error('项目不存在')
  projectId = value
  db.put('project', value)
  const last = db.get<string>('lastTask:' + value, '')
  activeId = (last && db.run(last)?.projectId === value ? last : db.history(value)[0]?.id) || ''
}
function addProject(dir: string) {
  const root = rootPath(dir)
  const match = projects.find((p) => p.root === root)
  const p = match || { id: randomUUID(), name: basename(root), root, memory: '' }
  if (!match) {
    projects.unshift(p)
    db.put('projects', projects)
  }
  selectProject(p.id)
}
async function secret(keyId: string) {
  const encrypted = db.key(keyId)
  if (!encrypted) return
  return host.decrypt(encrypted)
}
async function checkModel(p: Profile, finishing = false, silent = false) {
  if (!finishing && login?.id === p.id) return
  const request = Symbol()
  checks.set(p.id, request)
  const [, billing, fmt, url] = services[p.provider]
  let result: string
  try {
    if (billing === 'api' && !hasRates(p)) result = '等待匹配价格 · 暂不参与任务'
    else if (billing === 'local') {
      const items = await listLocal(fetch, p.localPort)
      result = items.some((m) => m === p.model || m === p.model + ':latest')
        ? localReady
        : 'Ollama 未列出此本地模型'
    } else if (!url && fmt !== 'chat') result = await detect(p, host.home)
    else result = db.key(p.id) ? '密钥已加密 · 未验证推理权限' : '未配置密钥'
  } catch (e) {
    result = e instanceof Error ? e.message : '无法检测'
  }
  if (checks.get(p.id) !== request || !profiles.includes(p)) return
  checks.delete(p.id)
  status[p.id] = result
  if (result !== codexReady) forgetConnection(p.id)
  if (!silent) notify()
}

// Login and a real one-call test always use the same CLI, identity and environment
// as team calls. A connection check never sends project files or memory.
function connect(p: Profile, kind: 'login' | 'separate' | 'test' | 'limits') {
  idle()
  if (kind !== 'login' && p.provider !== 'codex') throw Error('此操作仅支持 Codex')
  if ((kind === 'test' || kind === 'limits') && (status[p.id] !== codexReady || !p.enabled))
    throw Error('请先检查 ChatGPT 登录')
  if (kind === 'login' && p.provider === 'codex' && status[p.id] !== codexSignIn)
    throw Error('请检查当前登录方式。保留已有账号时，请使用独立登录。')
  const candidate = kind === 'separate' ? { ...p, separateLogin: true } : p
  const exe = binary(services[p.provider][2], p.binary)
  const env = codexEnvironment(candidate, environment(host.proxy), host.home)
  const controller = new AbortController()
  const signal = AbortSignal.any([
    controller.signal,
    AbortSignal.timeout(kind === 'test' ? 90000 : kind === 'limits' ? 45000 : 240000),
  ])
  login = { id: p.id, controller }
  checks.delete(p.id)
  if (kind === 'limits') {
    delete limits[p.id]
    delete limitsIssue[p.id]
  } else if (kind === 'test') delete tests[p.id]
  else forgetConnection(p.id)
  status[p.id] = kind === 'test' ? checkingCodex : kind === 'limits' ? '正在查询官方额度' : authPending
  notify()
  void perform().catch(() => host.failure())
  async function perform() {
    let failure: string | undefined
    try {
      if (kind === 'limits') {
        const current = await readCodexLimits(exe, env, signal)
        signal.throwIfAborted()
        limits[p.id] = current
      } else if (kind === 'test') {
        const invoke = providers(async () => undefined, undefined, host.proxy, host.home)
        const receipt = await invoke(p, codexTestPrompt, signal)
        if (receipt.text.trim() !== 'OMNITEAM_OK') throw Error('CLI 有回复，但校验内容不符')
        tests[p.id] = { ok: true, at: Date.now(), input: receipt.input, output: receipt.output }
        if (stats[p.id]) {
          stats[p.id].blockedUntil = 0
          stats[p.id].streak = 0
          db.put('stats', stats)
        }
      } else {
        if (p.provider === 'codex') {
          const existing = await detect(candidate, host.home)
          signal.throwIfAborted()
          // Never overwrite a separate CLI account that is already signed in.
          if (existing !== codexReady && existing !== codexSignIn) throw Error(existing)
          if (existing === codexSignIn) {
            const res = await command(exe, ['login'], tmpdir(), env, signal)
            if (res.code !== 0) throw Error('官方登录未完成，请确认浏览器已打开并重试')
          }
          const confirmed = await detect(candidate, host.home)
          signal.throwIfAborted()
          if (confirmed !== codexReady) throw Error(confirmed)
          if (kind === 'separate') {
            profiles = profiles.map((x) => (x.id === p.id ? candidate : x))
            delete stats[p.id]
            db.atomic(() => {
              db.put('profiles', profiles)
              db.put('stats', stats)
            })
          }
        } else {
          const result = await command(exe, ['auth', 'login'], tmpdir(), env, signal)
          if (result.code !== 0) throw Error('官方登录未完成')
        }
      }
    } catch (e) {
      if (e instanceof CodexSetupError) {
        failure = e.status
        forgetConnection(p.id)
      }
      if (!controller.signal.aborted) {
        const issue = signal.aborted
          ? '连接操作超时，请检查网络'
          : e instanceof Error
            ? e.message
            : '连接检查失败'
        if (kind === 'limits') limitsIssue[p.id] = issue
        else tests[p.id] = { ok: false, at: Date.now(), issue }
      }
    } finally {
      const currentProfile = profiles.find((x) => x.id === p.id)
      const recent = tests[p.id]
      if (currentProfile) {
        if (failure) status[p.id] = failure
        else await checkModel(currentProfile, true)
        if (profiles.includes(currentProfile) && recent && !recent.ok) tests[p.id] = recent
      }
      login = undefined
      notify()
      host.finished()
    }
  }
}
const apiKey = z.string().trim().max(4096).optional()
// An encrypted key may only be reused at its original destination. Never
// pass a copied key to a CLI, a changed URL, a catalog or the renderer.
function keyOwner(source: string, provider: Profile['provider'], endpoint: string) {
  const p = profiles.find((x) => x.id === source)
  if (
    !p ||
    p.provider !== provider ||
    p.endpoint !== endpoint ||
    services[provider][1] !== 'api' ||
    !db.key(p.id)
  )
    throw Error('连接已变化，请重新输入此服务的 API Key')
  return p
}
async function listModels(data: unknown) {
  const query = z
    .object({
      provider: profileSchema.shape.provider,
      endpoint: z.string().max(400).default(''),
      key: apiKey,
      source: id.optional(),
    })
    .strict()
    .parse(data)
  const { provider, endpoint, source } = query
  accountUrl(provider, endpoint)
  if (query.key && source) throw Error('请选择一种密钥来源')
  const stored = source ? keyOwner(source, provider, endpoint) : undefined
  const key = stored ? await secret(stored.id) : query.key
  if (!key || (stored && !profiles.includes(stored))) throw Error('请输入 API Key 或使用已保存的密钥')
  return readAccount(provider, endpoint, key, host.transport)
}
function validateModel(p: Profile) {
  const [, billing, fmt, url] = services[p.provider]
  if (billing !== 'api') Object.assign(p, pricedFields())
  else if (p.input === null && p.output === null) {
    Object.assign(p, pricedFields(matchPrice(p.provider, p.model)))
  }
  validateEndpoint(p, true)
  if (p.binary) {
    if (url || fmt === 'chat') throw Error('该适配器不使用外部程序')
    binary(fmt, p.binary)
  }
}
async function putModel(data: unknown) {
  const {
    profile: p,
    key,
    reuse,
    additional,
  } = z
    .object({
      profile: profileSchema,
      additional: z.array(profileSchema).max(99).default([]),
      key: apiKey,
      reuse: id.optional(),
    })
    .strict()
    .parse(data)
  const batch = [p, ...additional]
  const old = profiles.find((x) => x.id === p.id)
  const [, billing, fmt] = services[p.provider]
  if (additional.length) {
    if (
      old ||
      billing !== 'api' ||
      fmt === 'claude' ||
      (!key && !reuse) ||
      batch.some((x) => x.provider !== p.provider || x.endpoint !== p.endpoint || x.binary)
    )
      throw Error('一次只能为同一服务和地址添加新的 API 模型')
    if (
      new Set(batch.map((x) => x.id)).size !== batch.length ||
      new Set(batch.map((x) => routeName(x.provider, x.model))).size !== batch.length
    )
      throw Error('所选型号重复，请保留一个')
  }
  for (const item of batch) validateModel(item)
  const changed =
    old &&
    (p.provider !== old.provider ||
      p.endpoint !== old.endpoint ||
      p.binary !== old.binary ||
      p.localPort !== old.localPort ||
      !!p.separateLogin !== !!old.separateLogin)
  if (reuse && (key || old || fmt === 'claude' || billing !== 'api')) throw Error('无法为此连接复用密钥')
  if (billing === 'api' && !key && !reuse && (changed || !db.key(p.id)))
    throw Error('请为此目标重新输入 API Key')
  let encrypted: Buffer | undefined
  if (reuse) {
    const source = keyOwner(reuse, p.provider, p.endpoint)
    const siblings = db.keyGroups().find((group) => group.includes(source.id)) ?? [source.id]
    const used = profiles.filter(
      (x) => siblings.includes(x.id) && x.provider === p.provider && x.endpoint === p.endpoint,
    )
    if (
      batch.some((item) =>
        used.some((x) => routeName(p.provider, item.model) === routeName(p.provider, x.model)),
      )
    )
      throw Error('这个密钥已添加该型号，请直接在任务中选择')
    encrypted = db.key(source.id)
    if (!encrypted) throw Error('密钥已移除')
  }
  if (key && billing === 'api') {
    encrypted = await host.encrypt(key)
  }
  idle()
  if (
    profiles.find((x) => x.id === p.id) !== old ||
    additional.some((item) => profiles.some((x) => x.id === item.id))
  )
    throw Error('连接已变化，请重新打开')
  const next = old ? profiles.map((x) => (x === old ? p : x)) : [...profiles, ...batch]
  const nextStats = { ...stats }
  db.atomic(() => {
    const generations = db.get<Record<string, string>>('credentialRevisions', {})
    for (const item of batch) {
      if (encrypted || changed || billing !== 'api') db.setKey(item.id, encrypted)
      if (encrypted || changed) generations[item.id] = randomUUID()
      if (changed || old?.model !== item.model || key) delete nextStats[item.id]
    }
    if (encrypted || changed) db.put('credentialRevisions', generations)
    db.put('profiles', next)
    db.put('stats', nextStats)
  })
  // Publish the new in-memory state only after all vault and profile writes commit.
  profiles = next
  stats = nextStats
  for (const item of batch) {
    delete status[item.id]
    forgetConnection(item.id)
    // The batch is HTTP-only. Its synchronous checks are published once by dispatch.
    void checkModel(item, false, additional.length > 0)
  }
}
function validateContext(id: string, spec: z.infer<typeof requestSchema>) {
  if (projectId !== id) throw Error('项目已经切换')
  if (spec.reference) {
    const parent = db.run(spec.reference.runId)
    if (!parent || parent.projectId !== id || referenceFrom(parent)?.text !== spec.reference.text)
      throw Error('引用的交付结果已不可用，请移除引用或重新选择')
  }
}
function prepare(data: unknown, saved?: StoredRun, additional?: number) {
  idle()
  const {
    spec,
    project: id,
    models,
    consent,
    sharedDigest,
  } = z
    .object({
      spec: requestSchema,
      project: z.string(),
      models: z.array(z.string().uuid()).min(1).max(100),
      consent: z.boolean(),
      sharedDigest: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    })
    .parse(data)
  if (!saved && !spec.consultation) spec.dialogueRounds ??= 3
  validateContext(id, spec)
  if (!sharedDigest) throw Error('请先预览本轮共享内容')
  const enabled = profiles.filter(
    (p) =>
      models.includes(p.id) &&
      available(p, status[p.id]) &&
      (spec.budget > 0 || services[p.provider][1] !== 'api'),
  )
  if (enabled.length !== new Set(models).size)
    throw Error('候选模型状态或预算已变化，请重新核对本轮授权')
  if (enabled.some((p) => p.provider === 'zcode' || p.provider === 'kimiCode') && !consent)
    throw Error('请先确认本地 CLI 的登录方式与扩展权限')
  if (!enabled.length) throw Error('请选择可用模型')
  const invoke = providers(secret, host.transport, host.proxy, host.home)
  return new Engine({
    base,
    saved,
    additional,
    credentials: db.get('credentialRevisions', {}),
    keyGroups: db.keyGroups(),
    profiles: enabled,
    roles,
    stats,
    project: project(),
    expectedContext: sharedDigest,
    spec,
    save,
    refresh: notify,
    invoke: async (p, ...args) => {
      try {
        return await invoke(p, ...args)
      } catch (e) {
        if (e instanceof CodexSetupError) {
          checks.delete(p.id)
          status[p.id] = e.status
          forgetConnection(p.id)
          notify()
        }
        throw e
      }
    },
  })
}

function continueTask(data: unknown, preview: boolean) {
  idle()
  const query = z
    .object({
      runId: id,
      additional: z.number().int().min(1).max(37).optional(),
      consent: z.literal(true).optional(),
      digest: z.string().length(64).optional(),
    })
    .strict()
    .parse(data)
  const r = db.run(query.runId)
  if (!r || r.id !== activeId || r.projectId !== projectId || !r.journal || !r.authorizedModels)
    throw Error('请选择有保存进度的原任务')
  if (!preview && !query.consent) throw Error('请先核对并授权续跑')
  validateContext(projectId, r.spec)
  const input = previewShared(project(), r.spec)
  const digest = fingerprint([
    r.id,
    r.calls,
    r.restarts,
    r.additionalCalls,
    query.additional,
    input.digest,
    r.journal,
  ])
  if (!preview && digest !== query.digest) throw Error('续跑内容已变化，请重新确认')
  const engine = prepare(
    {
      project: projectId,
      models: r.authorizedModels,
      spec: r.spec,
      consent: preview || query.consent,
      sharedDigest: input.digest,
    },
    r,
    query.additional,
  )
  if (preview) return { ...input, digest, savedFiles: savedFiles(r) }
  return launch(engine)
}
function launch(engine: Engine) {
  current = engine
  activeId = engine.run.id
  db.put('lastTask:' + projectId, activeId)
  void engine
    .start()
    .catch(() => {
      host.failure()
    })
    .finally(() => {
      current = undefined
      notify()
      host.finished()
    })
  return activeId
}
async function action(type: string, data: any) {
  switch (type) {
    case 'autoPrices':
      db.put('autoPrices', z.boolean().parse(data))
      break
    case 'appearance':
      db.put('theme', z.enum(['light', 'dark']).parse(data))
      break
    case 'widget':
    case 'main':
      widget = host.display(type, small, scale)
      break
    case 'locate': {
      const link = z
        .object({
          runId: id,
          event: z.number().int().nonnegative().optional(),
          role: roleSchema.shape.id.optional(),
          files: z.literal(true).optional(),
        })
        .strict()
        .parse(data)
      const r = db.run(link.runId)
      if (
        !r ||
        r.projectId !== projectId ||
        r.id !== activeId ||
        (link.event != null &&
          r.events[link.event]?.kind !== 'message' &&
          !r.events[link.event]?.unavailable) ||
        (link.role && !r.roles.some((role) => role.id === link.role))
      )
        throw Error('当前任务已切换')
      focus = { ...link, id: randomUUID() }
      widget = host.display('main', small, scale)
      break
    }
    case 'conceal':
      concealed = z.boolean().parse(data)
      db.put('concealed', concealed)
      break
    case 'small':
      small = !small
      db.put('small', small)
      host.display(type, small, scale)
      break
    case 'zoom':
      scale = z.number().min(0.85).max(1.3).parse(data)
      db.put('scale', scale)
      host.display(type, small, scale)
      break
    case 'pause':
      current?.pause()
      break
    case 'resume':
      current?.resume()
      break
    case 'shelve':
      if (!current || current.run.id !== id.parse(data)) throw Error('任务已切换，无法暂存')
      current.shelve()
      break
    case 'backlog':
      return db.backlog(z.number().int().nonnegative().max(10000000).parse(data))
    case 'openPending': {
      idle()
      const runId = id.parse(data)
      const target = db.run(runId)
      if (!target || !db.hasPending(runId)) throw Error('任务状态已变化，请重新打开待办')
      selectProject(target.projectId)
      activeId = target.id
      db.put('lastTask:' + projectId, activeId)
      break
    }
    case 'stop':
      current?.stop()
      break
    case 'taskPreview': {
      const query = z.object({ project: id, runId: id }).strict().parse(data)
      if (query.project !== projectId) throw Error('项目已切换')
      const task = db.preview(projectId, query.runId)
      if (!task) throw Error('此任务已不可用')
      return task
    }
    case 'search': {
      const query = z
        .object({
          project: id,
          text: z.string().max(200),
          filter: z.enum(['all', 'pending', 'approval', 'done', 'failed']),
          offset: z.number().int().min(0).max(10000000).optional(),
        })
        .parse(data)
      if (query.project !== projectId) throw Error('项目已切换')
      return db.history(projectId, query.text, query.filter, query.offset)
    }
    case 'files':
      return inventory(project().root)
    case 'previewShared': {
      idle()
      const query = z.object({ project: id, spec: requestSchema }).strict().parse(data)
      validateContext(query.project, query.spec)
      return previewShared(project(), query.spec)
    }
    case 'previewRecovery':
      return continueTask(data, true)
    case 'recover':
      return continueTask(data, false)
    case 'quickStart': {
      idle()
      const request = z
        .object({ project: id, spec: requestSchema, model: profileSchema })
        .strict()
        .parse(data)
      const { spec, model } = request
      validateContext(request.project, spec)
      const currentModel = profiles.find((p) => p.id === model.id)
      if (
        activeId ||
        !currentModel ||
        fingerprint(currentModel) !== fingerprint(model) ||
        !quickLaunch(spec, [currentModel], 0)
      )
        throw Error('任务或连接已变化，请核对本轮授权')
      const view = previewShared(project(), spec)
      if (!quickLaunch(spec, [currentModel], 0, view)) throw Error('检测到新增共享内容，请先核对')
      return launch(
        prepare({
          project: request.project,
          spec,
          models: [model.id],
          consent: false,
          sharedDigest: view.digest,
        }),
      )
    }
    case 'start':
      return launch(prepare(data))
    case 'saveAnswer': {
      const { runId } = z.object({ runId: id }).strict().parse(data)
      const r = db.run(runId)
      if (!r || r.id !== activeId || r.projectId !== projectId) throw Error('请重新打开要导出的任务')
      return saveAnswer(host.home, r)
    }
    case 'previewReport':
    case 'saveReport': {
      const query = z
        .object({
          runId: id,
          scope: reportScope,
          digest: z
            .string()
            .regex(/^[\da-f]{64}$/)
            .optional(),
        })
        .strict()
        .parse(data)
      const r = db.run(query.runId)
      if (!r || r.id !== activeId || r.projectId !== projectId) throw Error('请重新打开要导出的任务')
      if (type === 'previewReport') return previewReport(r, query.scope)
      if (!query.digest) throw Error('请先预览报告')
      return saveReport(host.home, r, query.scope, query.digest)
    }
    case 'showReports': {
      const err = await host.reveal(reportDirectory(host.home))
      if (err) throw Error('无法打开报告目录')
      return
    }
    case 'checkDisk': {
      const r = db.run(id.parse(data))
      if (
        !r ||
        r.id !== activeId ||
        r.projectId !== projectId ||
        !r.changes.length ||
        (r.stage !== 'approval' && r.stage !== 'done')
      )
        throw Error('请重新选择有文件的待审批或已完成任务')
      return checkDisk(project().root, r.changes, r.stage)
    }
    case 'approve': {
      idle()
      const { runId, accept } = z.object({ runId: id, accept: z.boolean() }).parse(data)
      const r = db.run(runId)
      if (!r || r.id !== activeId) throw Error('请重新打开提案')
      approve(r, project(), accept)
      save(r)
      break
    }
    case 'switch':
      idle()
      selectProject(id.parse(data))
      break
    case 'open': {
      idle()
      const loc = await host.open()
      idle()
      if (loc) addProject(loc)
      break
    }
    case 'new': {
      idle()
      const name = projectName.parse(data)
      const parent = join(host.home, 'projects')
      mkdirSync(parent, { recursive: true })
      const dir = join(parent, name)
      if (existsSync(dir)) throw Error('项目目录已存在')
      mkdirSync(dir)
      addProject(dir)
      break
    }
    case 'reveal': {
      const path = data === 'history' && activeId ? join(base, activeId) : project().root
      if (rootPath(path) !== path) throw Error('路径已改变')
      const err = await host.reveal(path)
      if (err) throw Error(err)
      break
    }
    case 'memory': {
      idle()
      const next = editMemory(project(), data, (key) => db.run(key))
      const updated = projects.map((p) => (p.id === next.id ? next : p))
      db.put('projects', updated)
      projects = updated
      break
    }
    case 'run': {
      idle()
      if (data && db.run(id.parse(data))?.projectId !== projectId) throw Error('无效的历史记录')
      focus = undefined
      activeId = data || ''
      break
    }
    case 'forget': {
      idle()
      if (activeId !== id.parse(data)) throw Error('请选择记录')
      Workspace.discard(base, activeId)
      db.removeRun(activeId)
      activeId = ''
      break
    }
    case 'prices':
      return readPrices(profileSchema.shape.provider.parse(data), host.transport)
    case 'accountModels':
      idle()
      return listModels(data)
    case 'model':
      idle()
      await putModel(data)
      break
    case 'check': {
      idle()
      forgetConnection(id.parse(data))
      const p = profiles.find((p) => p.id === data)
      if (p) await checkModel(p)
      break
    }
    case 'remove': {
      idle()
      const key = id.parse(data)
      if (roles.some((r) => r.pin === key)) throw Error('请先取消角色的模型锁定')
      profiles = profiles.filter((p) => p.id !== key)
      delete stats[key]
      delete status[key]
      forgetConnection(key)
      checks.delete(key)
      db.atomic(() => {
        db.put('profiles', profiles)
        db.put('stats', stats)
        db.setKey(key)
        const generations = db.get<Record<string, string>>('credentialRevisions', {})
        delete generations[key]
        db.put('credentialRevisions', generations)
      })
      break
    }
    case 'role': {
      idle()
      const r = roleSchema.parse(data)
      checkText(r.name)
      checkText(r.duty)
      if (['leader', 'reviewer'].includes(r.id) && !r.enabled) throw Error('负责人和审核员必须启用')
      if (r.pin && !profiles.some((p) => p.id === r.pin && p.skills.includes(r.skill)))
        throw Error('模型缺少该能力标签')
      if (!roles.some((x) => x.id === r.id) && roles.length >= 20) throw Error('最多 20 个角色')
      roles = roles.some((x) => x.id === r.id)
        ? roles.map((x) => (x.id === r.id ? r : x))
        : [...roles, r]
      db.put('roles', roles)
      break
    }
    case 'dropRole': {
      idle()
      if (defaults.some((r) => r.id === data)) throw Error('内置角色不可删除')
      roles = roles.filter((r) => r.id !== data)
      db.put('roles', roles)
      break
    }
    case 'local':
      return listLocal(fetch, portNumber.optional().parse(data))
    case 'cancelConnect': {
      if (login?.id === data) login?.controller.abort()
      break
    }
    case 'codexLimits':
    case 'testCodex':
    case 'separateLogin':
    case 'login': {
      idle()
      const key =
        type === 'login' || type === 'codexLimits'
          ? id.parse(data)
          : z.object({ id, consent: z.literal(true) }).parse(data).id
      const p = profiles.find(
        (p) => p.id === key && (p.provider === 'codex' || p.provider === 'claudePlan'),
      )
      if (!p) throw Error('找不到连接')
      if (type === 'separateLogin' && (p.separateLogin || !needsSeparateLogin(status[p.id])))
        throw Error('当前连接无需修复')
      connect(
        p,
        type === 'testCodex'
          ? 'test'
          : type === 'codexLimits'
            ? 'limits'
            : type === 'separateLogin'
              ? 'separate'
              : 'login',
      )
      break
    }
    default:
      throw Error('不支持的操作')
  }
  notify()
}

export function initService(platform: Platform) {
  host = platform
  checks.clear()
  status = {}
  for (const cache of [limits, limitsIssue, tests])
    for (const key of Object.keys(cache)) delete cache[key]
  const home = host.home
  mkdirSync(home, { recursive: true })
  base = join(home, 'workspaces')
  db = new Store(join(home, 'omniteam.db'))
  projects = db.get<Project[]>('projects', [])
  if (!projects.length) {
    const folder = join(home, 'projects', '我的工作区')
    mkdirSync(folder, { recursive: true })
    addProject(folder)
  }
  selectProject(db.get('project', projects[0].id))
  profiles = db.get<Profile[]>('profiles', [defaultProfile(randomUUID())])
  db.put('profiles', profiles)
  roles = db.get('roles', defaults)
  stats = db.get('stats', {})
  scale = db.get('scale', 1)
  small = db.get('small', false)
  concealed = db.get('concealed', false)

  for (const p of profiles) void checkModel(p)
}
export function widgetClosed() {
  widget = false
  notify()
}
export function shutdown() {
  login?.controller.abort()
  current?.stop()
  return !!current || !!login
}
export function closeDatabase() {
  db?.close()
}
export function active() {
  return !!current
}
export function getStore() {
  return db
}
export async function dispatch(panel: boolean, type: string, data: unknown) {
  try {
    if (
      panel &&
      ![
        'main',
        'locate',
        'conceal',
        'small',
        'zoom',
        'widget',
        'pause',
        'resume',
        'shelve',
        'stop',
      ].includes(type)
    )
      throw Error('监视器无此权限')
    return { ok: true, value: await action(type, data) }
  } catch (e) {
    return {
      ok: false,
      error:
        e instanceof z.ZodError
          ? '请检查输入内容：' + e.issues[0].path.join('.') + ' ' + e.issues[0].message
          : e instanceof Error
            ? e.message
            : '操作失败',
    }
  }
}
