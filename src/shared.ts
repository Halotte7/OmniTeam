import { z } from 'zod'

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
  ollama: ['Ollama', 'local', 'ollama', 'http://127.0.0.1:11434/api/chat'],
  compatible: ['OpenAI Compatible', 'api', 'chat', ''],
} as const
export type Provider = keyof typeof services
export type Billing = (typeof services)[Provider][1]
export const channel = { subscription: '订阅 CLI', api: 'API', local: '本地' }
export const codexReady = 'ChatGPT 已登录'
export const claudeReady = 'Claude 订阅已登录'
export const localReady = '本地模型可用'
export const portNumber = z.number().int().min(1024).max(65535)
export function available(p: Profile, status: string | undefined) {
  if (!p.enabled || !status) return false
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
const price = z.number().positive().max(1e5).nullable()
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
  endpoint: z.string().max(400).default(''),
  localPort: portNumber.optional(),
  binary: z.string().max(500).default(''),
})
export type Profile = z.infer<typeof profileSchema>
export function modelName(p: Profile) {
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

export type Project = { id: string; name: string; root: string; memory: string }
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
  localOnly: z.boolean().optional(),
})
export type RequestSpec = z.infer<typeof requestSchema>
export type Stats = {
  success: number
  failure: number
  latency: number
  blockedUntil: number
  streak: number
}
export type Usage = { input?: number; output?: number; cached?: number; actualUsd?: number }
export type Receipt = Usage & { text: string; model?: string }
export type Charge = Usage & {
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
}
export const live = (s: Stage) =>
  ['planning', 'working', 'negotiating', 'reviewing', 'revising'].includes(s)
export type Job = {
  id: string
  role: string
  task: string
  deps: string[]
  level: Level
  state: 'queued' | 'running' | 'done' | 'failed' | 'stopped'
  model?: string
  summary?: string
}
export type Message = {
  at: number
  from: string
  to: string
  text: string
  kind: 'route' | 'message' | 'status' | 'usage' | 'issue'
  job?: string
  charge?: Charge
}
export type FileEdit = { path: string; content: string }
export type Change = FileEdit & { before: string | null; author: string }
export type Run = {
  id: string
  projectId: string
  created: number
  ended?: number
  spec: RequestSpec
  stage: Stage
  paused: boolean
  jobs: Job[]
  events: Message[]
  changes: Change[]
  result: string
  memory?: string
  error?: string
  commit?: string
  calls: number
  reserved: number
  models: string[]
  roles: Role[]
  revision?: number
}
export interface Snapshot {
  projects: Project[]
  projectId: string
  profiles: Profile[]
  keys: string[]
  stats: Record<string, Stats>
  roles: Role[]
  run?: Run
  history: Pick<Run, 'id' | 'created' | 'stage' | 'spec'>[]
  status: Record<string, string>
  busy: boolean
  widget: boolean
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
