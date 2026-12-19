import { join, basename } from 'node:path'
import { mkdirSync, existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { z } from 'zod'
import { Store } from '../core/store'
import { Engine, approve } from '../core/engine'
import { checkText, inventory, rootPath } from '../core/files'
import { Workspace } from '../core/workspace'
import { providers } from '../providers'
import { binary, command, detect, environment } from '../providers/cli'
import { listLocal, validateEndpoint } from '../providers/http'
import {
  available,
  localReady,
  portNumber,
  defaults,
  defaultProfile,
  profileSchema,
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
let widget = false,
  small = false,
  scale = 1,
  login: AbortController | undefined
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
  const run = activeId ? db.run(activeId) : undefined
  const display = { busy: !!current, widget, small, scale }
  if (panel) {
    // The monitor needs a goal, role names and receipts, never the project paths,
    // selected file bodies, memory, credentials or independent task histories.
    if (run) {
      run.changes = []
      run.spec.selected = []
      run.spec.folder = ''
      run.memory = undefined
      run.result = ''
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
    }
  }
  return {
    ...display,
    projects,
    projectId,
    profiles,
    keys: db.keys(),
    stats,
    roles,
    run,
    history: db.history(projectId),
    status,
  }
}
function idle() {
  if (current) throw Error('请先结束当前任务')
}
function selectProject(value: string) {
  if (!projects.some((p) => p.id === value)) throw Error('项目不存在')
  projectId = value
  db.put('project', value)
  activeId = db.history(value)[0]?.id || ''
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
async function checkModel(p: Profile) {
  const [, billing, fmt, url] = services[p.provider]
  try {
    if (billing === 'local') {
      const items = await listLocal(fetch, p.localPort)
      status[p.id] = items.some((m) => m === p.model || m === p.model + ':latest')
        ? localReady
        : 'Ollama 未列出此本地模型'
    } else if (!url && fmt !== 'chat') status[p.id] = await detect(p)
    else status[p.id] = db.key(p.id) ? '密钥已加密 · 未发起请求' : '未配置密钥'
  } catch (e) {
    status[p.id] = e instanceof Error ? e.message : '无法检测'
  }
  notify()
}
async function putModel(data: unknown) {
  const { profile: p, key } = z
    .object({ profile: profileSchema, key: z.string().trim().max(4096).optional() })
    .parse(data)
  validateEndpoint(p)
  const old = profiles.find((x) => x.id === p.id)
  const [, billing, fmt, url] = services[p.provider]
  if (p.binary) {
    if (url || fmt === 'chat') throw Error('该适配器不使用外部程序')
    binary(fmt, p.binary)
  }
  const changed =
    old &&
    (p.provider !== old.provider ||
      p.endpoint !== old.endpoint ||
      p.binary !== old.binary ||
      p.localPort !== old.localPort)
  if (billing === 'api' && !key && (changed || !db.key(p.id))) throw Error('请为此目标重新输入 API Key')
  let encrypted: Buffer | undefined
  if (key && billing === 'api') {
    encrypted = await host.encrypt(key)
  }
  idle()
  db.atomic(() => {
    if (encrypted || changed || billing !== 'api') db.setKey(p.id, encrypted)
    if (changed || old?.model !== p.model || key) delete stats[p.id]
    profiles = [...profiles.filter((x) => x.id !== p.id), p]
    db.put('profiles', profiles)
    db.put('stats', stats)
  })
  delete status[p.id]
  void checkModel(p)
}
function launch(data: unknown) {
  idle()
  const {
    spec,
    project: id,
    models,
    consent,
  } = z
    .object({
      spec: requestSchema,
      project: z.string(),
      models: z.array(z.string().uuid()).min(1).max(100),
      consent: z.boolean(),
    })
    .parse(data)
  if (projectId !== id) throw Error('项目已经切换')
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
  const engine = new Engine({
    base,
    profiles: enabled,
    roles,
    stats,
    project: project(),
    spec,
    save,
    invoke: providers(secret, host.transport, host.proxy),
  })
  current = engine
  activeId = engine.run.id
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
    case 'widget':
    case 'main':
      widget = host.display(type, small, scale)
      break
    case 'small':
      small = !small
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
    case 'stop':
      current?.stop()
      break
    case 'files':
      return inventory(project().root)
    case 'start':
      return launch(data)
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
      const name = z
        .string()
        .trim()
        .min(1)
        .max(50)
        .regex(/^[\p{L}\p{N}_ -]+$/u)
        .parse(data)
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
      const value = checkText(z.string().max(5000).parse(data))
      project().memory = value
      db.put('projects', projects)
      break
    }
    case 'run': {
      idle()
      if (data && db.run(id.parse(data))?.projectId !== projectId) throw Error('无效的历史记录')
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
    case 'model':
      idle()
      await putModel(data)
      break
    case 'check': {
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
      db.atomic(() => {
        db.put('profiles', profiles)
        db.put('stats', stats)
        db.setKey(key)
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
    case 'login': {
      idle()
      const p = profiles.find(
        (p) => p.id === data && (p.provider === 'codex' || p.provider === 'claudePlan'),
      )
      if (!p || login) throw Error('官方登录不可用或正在进行')
      const exe = binary(services[p.provider][2], p.binary)
      login = new AbortController()
      status[p.id] = '等待官方浏览器登录'
      void command(
        exe,
        p.provider === 'claudePlan' ? ['auth', 'login'] : ['login'],
        tmpdir(),
        environment(host.proxy),
        AbortSignal.any([login.signal, AbortSignal.timeout(180000)]),
      )
        .catch(() => {})
        .finally(() => {
          login = undefined
          void checkModel(p)
        })
      break
    }
    default:
      throw Error('不支持的操作')
  }
  notify()
}

export function initService(platform: Platform) {
  host = platform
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

  for (const p of profiles) void checkModel(p)
}
export function widgetClosed() {
  widget = false
  notify()
}
export function shutdown() {
  login?.abort()
  current?.stop()
  return !!current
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
    if (panel && !['main', 'small', 'zoom', 'widget', 'pause', 'resume', 'stop'].includes(type))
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
