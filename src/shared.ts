import { z } from 'zod'
import { recalledIds, type MemorySelection } from './core/retrieval'

export const services = {
  codex: ['Codex CLI', 'subscription', 'codex', ''],
  kimiCode: ['Kimi Code', 'subscription', 'kimi', ''],
  zcode: ['Zcode', 'subscription', 'zcode', ''],
  claudePlan: ['Claude Code', 'subscription', 'claude', ''],
  claudeCode: ['Claude Code (API)', 'api', 'claude', ''],
  openai: ['OpenAI', 'api', 'responses', 'https://api.openai.com/v1/responses'],
  deepseek: ['DeepSeek', 'api', 'chat', 'https://api.deepseek.com/chat/completions'],
  glm: ['GLM', 'api', 'chat', 'https://open.bigmodel.cn/api/paas/v4/chat/completions'],
  kimi: ['Kimi', 'api', 'chat', 'https://api.moonshot.cn/v1/chat/completions'],
  minimax: ['MiniMax', 'api', 'chat', 'https://api.minimax.cn/v1/chat/completions'],
  qwen: ['Qwen', 'api', 'chat', 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions'],
  claude: ['Claude', 'api', 'messages', 'https://api.anthropic.com/v1/messages'],
  gemini: ['Gemini', 'api', 'gemini', 'https://generativelanguage.googleapis.com/v1beta/models/'],
  openrouter: ['OpenRouter', 'api', 'chat', 'https://openrouter.ai/api/v1/chat/completions'],
  ollama: ['Ollama', 'local', 'ollama', 'http://127.0.0.1:11434/api/chat'],
  compatible: ['OpenAI Compatible', 'api', 'chat', ''],
} as const
export type Provider = keyof typeof services
export type Billing = (typeof services)[Provider][1]
export const channel = { subscription: '订阅 CLI', api: 'API', local: '本地' }
export const codexReady = 'ChatGPT 已登录'
export const codexRestricted = '已登录，但 Codex 的本地目录无法写入'
export const codexBlocked = 'Codex 无权写入当前登录目录'
export const codexHomeInvalid = 'CODEX_HOME 指向的目录不存在或不是文件夹'
export const codexApi = '使用了 API Key，订阅通道已停用'
export const codexSignIn = '需要登录 ChatGPT'
export const codexUnknown = '无法确认 Codex 登录方式，请重新检测'
export const codexNotFound = '未找到官方 Codex CLI'
export const authPending = '等待官方浏览器登录'
export const checkingCodex = '正在验证订阅执行'
export const needsSeparateLogin = (s?: string) =>
  s === codexRestricted || s === codexBlocked || s === codexApi || s === codexHomeInvalid
export const claudeReady = 'Claude 订阅已登录'
export const localReady = '本地模型可用'
export const portNumber = z.number().int().min(1024).max(65535)
export function available(p: Profile, status: string | undefined) {
  if (!p.enabled || !status) return false
  if (services[p.provider][1] === 'api' && !hasRates(p)) return false
  if (p.provider === 'codex') return status === codexReady
  if (p.provider === 'ollama') return status === localReady
  if (p.provider === 'claudePlan') return status === claudeReady
  if (['kimiCode', 'zcode', 'claudeCode'].includes(p.provider)) return status.startsWith('已安装 ')
  return status.startsWith('密钥已加密')
}
export const skills = ['plan', 'code', 'research', 'design', 'analysis', 'review'] as const
export const labels = {
  plan: '规划',
  code: '编程',
  research: '研究',
  design: '设计',
  analysis: '分析',
  review: '审核',
}
export const difficulty = z.union([z.literal(1), z.literal(2), z.literal(3)])
export type Level = z.infer<typeof difficulty>
const rate = z.number().nonnegative().max(1e5)
const price = rate.nullable()
const pricing = z.object({
  source: z.enum(['official', 'models.dev', 'openrouter']),
  asOf: z.iso.date(),
  bands: z
    .array(
      z.object({
        from: z.number().int().positive().max(10_000_000),
        input: rate.positive(),
        output: rate.positive(),
      }),
    )
    .max(4)
    .refine((bands) => bands.every((band, index) => !index || band.from > bands[index - 1].from))
    .optional(),
})
export type Pricing = z.infer<typeof pricing>
export const profileSchema = z.object({
  id: z.string().uuid(),
  provider: z.enum(Object.keys(services) as [Provider, ...Provider[]]),
  model: z
    .string()
    .trim()
    .max(120)
    .regex(/^([a-zA-Z0-9][\w./:@+-]*)?$/),
  tier: difficulty,
  skills: z.array(z.enum(skills)).min(1).max(6),
  enabled: z.boolean(),
  input: price,
  output: price,
  pricing: pricing.optional(),
  endpoint: z.string().max(400).default(''),
  localPort: portNumber.optional(),
  localThreads: z.number().int().min(1).max(64).optional(),
  binary: z.string().max(500).default(''),
  separateLogin: z.boolean().optional(),
})
export type Profile = z.infer<typeof profileSchema>
export function hasRates(p: Profile) {
  if (p.input == null || p.output == null) return false
  if (p.input > 0 && p.output > 0) return true
  // Only a verified free API route may have zero rates. Budget consent still applies.
  return (
    p.input === 0 &&
    p.output === 0 &&
    ((p.provider === 'glm' && p.model === 'glm-4.7-flash') ||
      (p.provider === 'openrouter' && p.model.endsWith(':free') && p.pricing?.source === 'openrouter'))
  )
}
export function modelName(p: Profile) {
  if (p.provider === 'codex') {
    return 'Codex CLI / ' + (p.model || 'ChatGPT') + (p.separateLogin ? ' · 独立登录' : '')
  }
  const port =
    p.provider === 'ollama' && p.localPort && p.localPort !== 11434
      ? ' (127.0.0.1:' + p.localPort + ')'
      : ''
  return services[p.provider][0] + ' / ' + (p.model || 'CLI 默认') + port
}
export function defaultProfile(id: string, provider: Provider = 'codex'): Profile {
  return {
    id,
    provider,
    model: '',
    tier: 2,
    skills: [...skills],
    enabled: true,
    input: null,
    output: null,
    endpoint: '',
    binary: '',
  }
}
export const roleSchema = z.object({
  id: z.string().regex(/^[a-z][a-z0-9_-]{0,44}$/i),
  name: z.string().trim().min(1).max(36),
  duty: z.string().trim().min(1).max(800),
  skill: z.enum(skills),
  pin: z.string().uuid().nullable().default(null),
  enabled: z.boolean(),
})
export type Role = z.infer<typeof roleSchema>
export const defaults: Role[] = [
  ['leader', 'Team Leader', 'plan', '分析目标，制定验收条件，拆分任务并选择合适的成员。'],
  ['architect', 'Architect', 'plan', '设计系统结构、边界与接口，协调不兼容的提案。'],
  ['researcher', 'Researcher', 'research', '核查材料与依据，区分已知事实和待核实信息。'],
  ['developer', 'Developer', 'code', '实现可维护的代码，编写测试并说明验证方法。'],
  ['analyst', 'Analyst', 'analysis', '校验数据和约束，解释计算、假设与不确定性。'],
  ['designer', 'Designer', 'design', '设计用户体验、信息结构和视觉规范。'],
  ['reviewer', 'Reviewer', 'review', '独立检查正确性、安全、遗漏和冲突，提出具体修订要求。'],
].map(([id, name, skill, duty]) => ({
  id,
  name,
  duty,
  skill: skill as Role['skill'],
  enabled: true,
  pin: null,
}))

export const noteKinds = { fact: '事实', decision: '决策', rule: '约束', term: '术语' }
export type NoteKind = keyof typeof noteKinds
export type ProjectNote = {
  id: string
  text: string
  kind: NoteKind
  updated: number
  source?: string
  revised?: boolean
  archived: boolean
  manual?: boolean
}
export type Project = {
  id: string
  name: string
  root: string
  memory: string
  notes?: ProjectNote[]
  memoryVersion?: number
}
export function shareableNotes(p: Project) {
  return [
    ...(p.memory ? [{ id: 'brief', text: p.memory, title: '项目笔记', manual: false }] : []),
    ...(p.notes ?? [])
      .filter((n) => !n.archived)
      .map((n) => ({ id: n.id, text: n.text, title: noteKinds[n.kind], manual: !!n.manual })),
  ]
}
// This projection is shared by the picker, its counter and the worker.
export function notesFor(p: Project, spec: MemorySelection) {
  if (!spec.useMemory) return []
  const entries = shareableNotes(p)
  if (spec.smartMemory) {
    const ids = spec.memoryIds ?? recalledIds(p, spec)
    return ids.flatMap((id) => entries.filter((n) => n.id === id && !n.manual))
  }
  return entries.filter((n) => (spec.memoryIds ? spec.memoryIds.includes(n.id) : !n.manual))
}
export const projectName = z
  .string()
  .trim()
  .min(1)
  .max(50)
  .regex(/^[\p{L}\p{N}_ -]+$/u)
export const requestSchema = z.object({
  goal: z.string().trim().min(1).max(6000),
  mode: z.enum(['guided', 'auto']),
  budget: z.number().min(0).max(10000),
  calls: z.number().int().min(3).max(40),
  selected: z.array(z.string().min(1).max(260)).max(30),
  folder: z.string().max(180),
  parallel: z.number().int().min(1).max(4),
  allowFiles: z.boolean(),
  useMemory: z.boolean(),
  smartMemory: z.boolean().optional(),
  memoryIds: z
    .array(z.union([z.literal('brief'), z.string().uuid()]))
    .max(61)
    .refine((ids) => new Set(ids).size === ids.length)
    .optional(),
  localOnly: z.boolean().optional(),
  independentReview: z.boolean().optional(),
  includeAll: z.boolean().optional(),
  // Absent on 0.4 checkpoints. Never default this while parsing a stored request.
  dialogueRounds: z.number().int().min(0).max(4).optional(),
  consultation: z.object({ from: roleSchema.shape.id, to: roleSchema.shape.id }).strict().optional(),
  timeoutMinutes: z.union([z.literal(4), z.literal(10), z.literal(20)]).optional(),
  workers: z
    .array(roleSchema.shape.id)
    .min(1)
    .max(18)
    .refine((ids) => new Set(ids).size === ids.length)
    .optional(),
  assignments: z
    .array(z.object({ role: roleSchema.shape.id, model: profileSchema.shape.id }).strict())
    .max(20)
    .refine((rows) => new Set(rows.map((r) => r.role)).size === rows.length)
    .optional(),
  reference: z.object({ runId: z.string().uuid(), text: z.string().min(1).max(5000) }).optional(),
})
export type RequestSpec = z.infer<typeof requestSchema>
export function maxAssignments(calls: number, consult = false) {
  return Math.min(6, calls - 2 - (consult ? 2 : 0))
}
export function validConsultation(spec: Pick<RequestSpec, 'consultation' | 'includeAll' | 'workers'>) {
  const pair = spec.consultation
  return (
    !pair ||
    !!(
      spec.includeAll &&
      pair.from !== pair.to &&
      spec.workers?.includes(pair.from) &&
      spec.workers.includes(pair.to)
    )
  )
}
export const isWorker = (r: Role) => r.id !== 'leader' && r.id !== 'reviewer'
export function eligibleRoles(
  roles: Role[],
  models: Profile[],
  spec: Pick<RequestSpec, 'workers' | 'budget' | 'localOnly' | 'assignments'>,
) {
  const bound = roles.flatMap((r) => {
    const selected = spec.assignments?.find((a) => a.role === r.id)?.model
    if (!selected) return [r]
    if (r.pin && r.pin !== selected) return []
    return [{ ...r, pin: selected }]
  })
  return bound.filter(
    (r) =>
      r.enabled &&
      (!spec.workers || !isWorker(r) || spec.workers.includes(r.id)) &&
      models.some(
        (p) =>
          p.enabled &&
          p.skills.includes(r.skill) &&
          (!r.pin || r.pin === p.id) &&
          (!spec.localOnly || services[p.provider][1] === 'local') &&
          (services[p.provider][1] !== 'api' || (spec.budget > 0 && hasRates(p))),
      ),
  )
}
export function assignmentsMatch(roles: Role[], spec: Pick<RequestSpec, 'assignments'>) {
  return (
    !spec.assignments ||
    spec.assignments.every((a) => roles.some((r) => r.id === a.role && r.pin === a.model))
  )
}
export type Stats = {
  success: number
  failure: number
  latency: number
  blockedUntil: number
  streak: number
}
export type Usage = { input?: number; output?: number; cached?: number; actualUsd?: number }
export type Receipt = Usage & { text: string; model?: string }
export type CodexWindow = { usedPercent: number; windowDurationMins?: number; resetsAt?: number }
export type CodexLimits = { at: number; windows: CodexWindow[] }
export function validLimits(snapshot?: CodexLimits, now = Date.now()) {
  if (!snapshot || now < snapshot.at || now - snapshot.at >= 600000) return
  const windows = snapshot.windows.filter((w) => w.resetsAt == null || w.resetsAt * 1000 > now)
  if (windows.length) return { at: snapshot.at, windows }
}
export type CodexTest = Pick<Receipt, 'input' | 'output'> & { at: number; ok: boolean; issue?: string }
export type Charge = Usage & {
  sequence?: number
  modelId: string
  billing: Billing
  estimate?: number
  reserved: number
  ms: number
  ok: boolean
}
export type Stage =
  | 'planning'
  | 'working'
  | 'negotiating'
  | 'reviewing'
  | 'revising'
  | 'approval'
  | 'done'
  | 'failed'
  | 'stopped'
  | 'rejected'
  | 'interrupted'
  | 'shelved'
export const stageNames: Record<Stage, string> = {
  planning: '规划中',
  working: '合作中',
  negotiating: '协商中',
  reviewing: '审核中',
  revising: '修订中',
  approval: '待批准',
  done: '已完成',
  failed: '运行失败',
  stopped: '已停止',
  rejected: '已拒绝',
  interrupted: '意外中断',
  shelved: '已暂存',
}
export const live = (s: Stage) =>
  ['planning', 'working', 'negotiating', 'reviewing', 'revising'].includes(s)
export type Job = {
  id: string
  role: string
  task: string
  deps: string[]
  level: Level
  writesFiles?: boolean
  state: 'queued' | 'running' | 'done' | 'failed' | 'stopped'
  model?: string
  started?: number
  ended?: number
  summary?: string
}
export const exchanges = {
  strategy: '方案',
  assignment: '派工',
  question: '提问',
  answer: '答复',
  handoff: '交付',
  proposal: '协商',
  decision: '仲裁',
  feedback: '退回',
  revision: '修订',
  approval: '通过',
}
export type Exchange = keyof typeof exchanges
export const activities = {
  plan: '制定计划',
  work: '处理任务',
  consult: '提出问题',
  answer: '答复问题',
  clarify: '整合答复',
  reassess: '重新判断',
  discuss: '协商方案',
  arbitrate: '合并冲突',
  review: '独立复核',
  revise: '修订提案',
}
export type Activity = keyof typeof activities
export type Message = {
  at: number
  from: string
  to: string
  text: string
  kind: 'route' | 'message' | 'status' | 'usage' | 'issue'
  job?: string
  exchange?: Exchange
  sourceCall?: number
  revision?: number
  round?: number
  replyTo?: number
  blocker?: string
  unavailable?: string
  waitUntil?: number
  charge?: Charge
  route?: {
    sequence: number
    model: string
    billing: Billing
    level: Level
    tier: Level
    retry: number
    lost?: boolean
    activity?: Activity
    mayAsk?: boolean
    receivedBytes?: number
    family?: string
  }
}
export type FileEdit = { path: string; content: string }
export type Change = FileEdit & { before: string | null; author: string }
export type DiskState = 'ready' | 'verified' | 'missing' | 'changed' | 'occupied' | 'blocked'
export type DiskCheck = {
  at: number
  files: { path: string; state: DiskState }[]
}
export type Delivery = { at: number; source: 'approval' | 'auto' }
export const reportScope = z
  .object({
    goal: z.boolean(),
    result: z.boolean(),
    messages: z.boolean(),
    paths: z.boolean(),
    models: z.boolean(),
  })
  .strict()
export type ReportScope = z.infer<typeof reportScope>
export const summaryOnly: ReportScope = {
  goal: false,
  result: false,
  messages: false,
  paths: false,
  models: false,
}
export type SharedPreview = {
  files: { path: string; content: string }[]
  memory: string
  digest: string
}
export type ReportPreview = { text: string; digest: string; hidden: number }
export type Recovery = {
  at: number
  next: string
  saved: number
  remaining: number
  finishedJobs: number
  extendBy?: number
  reason?: string
}
export type RecoveryPreview = SharedPreview & {
  savedFiles: { path: string; content: string; sequence: number }[]
}
export type Run = {
  id: string
  projectId: string
  created: number
  ended?: number
  spec: RequestSpec
  stage: Stage
  paused: boolean
  shelving?: boolean
  timing?: { at: number; elapsed: number; running: boolean }
  jobs: Job[]
  events: Message[]
  changes: Change[]
  delivery?: Delivery
  result: string
  memory?: string
  error?: string
  commit?: string
  calls: number
  reserved: number
  models: string[]
  authorizedModels?: string[]
  reviewerFamily?: string
  roles: Role[]
  revision?: number
  restarts?: number
  additionalCalls?: number
  recovery?: Recovery
}
// Preserve the original request (and its planning fingerprint) across renewals.
export function callLimit(run: Pick<Run, 'spec' | 'additionalCalls'>) {
  return Math.min(40, run.spec.calls + (run.additionalCalls ?? 0))
}
export function previousModels(run: Run) {
  return (
    run.authorizedModels ?? [...new Set(run.events.flatMap((e) => (e.charge ? [e.charge.modelId] : [])))]
  )
}
export type TaskSummary = Pick<Run, 'id' | 'created' | 'stage'> & {
  spec: Pick<RequestSpec, 'goal'>
  files: number
  pending: boolean
  match?: { inResult: boolean; before: string; text: string; after: string }
}
export type TaskPreview = Pick<Run, 'id' | 'stage' | 'result'> & { goal: string }
export type BacklogItem = Pick<Run, 'id' | 'projectId' | 'stage' | 'calls'> & {
  at: number
  goal: string
  saved: number
  total: number
  finished: number
}
export function referenceFrom(run: Run) {
  if (run.stage !== 'done' || !run.result.trim()) return
  const text = run.result.slice(0, 5000).replace(/[\uD800-\uDBFF]$/, '')
  return { runId: run.id, text }
}
export interface Snapshot {
  theme?: 'light' | 'dark'
  autoPrices?: boolean
  projects: Project[]
  projectId: string
  profiles: Profile[]
  keys: string[]
  stats: Record<string, Stats>
  roles: Role[]
  run?: Run
  history: TaskSummary[]
  backlog?: number
  status: Record<string, string>
  codexTests?: Record<string, CodexTest>
  codexLimits?: Record<string, CodexLimits>
  limitsIssue?: Record<string, string>
  connecting?: string
  busy: boolean
  widget: boolean
  concealed?: boolean
  focus?: { id: string; runId: string; event?: number; role?: string; files?: boolean }
  small: boolean
  scale: number
}
export type Bridge = {
  state: () => Promise<Snapshot>
  onChange: (f: () => void) => () => void
  act: (type: string, data?: unknown) => Promise<any>
}
declare global {
  interface Window {
    omni: Bridge
  }
}
