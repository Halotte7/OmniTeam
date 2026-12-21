import { services, profileSchema, defaultProfile, type Provider } from '../shared'
import { boundedJson, validateEndpoint, type Transport } from './http'
import { type Market, type Offer } from '../core/catalog'
import { moneyValue } from '../core/money'

const datasets: Partial<Record<Provider, string>> = {
  openai: 'openai',
  deepseek: 'deepseek',
  claude: 'anthropic',
  claudeCode: 'anthropic',
  gemini: 'google',
  kimi: 'moonshotai-cn',
  glm: 'zhipuai',
  minimax: 'minimax-cn',
  qwen: 'alibaba-cn',
}
const accountEndpoints: Partial<Record<Provider, string>> = {
  openai: 'https://api.openai.com/v1/models',
  deepseek: 'https://api.deepseek.com/models',
  glm: 'https://open.bigmodel.cn/api/paas/v4/models',
  kimi: 'https://api.moonshot.cn/v1/models',
  minimax: 'https://api.minimax.cn/v1/models',
  qwen: 'https://dashscope.aliyuncs.com/compatible-mode/v1/models',
  claude: 'https://api.anthropic.com/v1/models?limit=100',
  claudeCode: 'https://api.anthropic.com/v1/models?limit=100',
  gemini: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000',
}
function identifier(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value === value.trim() &&
    !value.includes('..') &&
    profileSchema.shape.model.safeParse(value).success
  )
}
function textModel(id: string) {
  return !/(?:^|[/:_.-])(?:embedding[s]?|moderation|image|transcribe|transcription|tts|realtime|audio|live|whisper|sora|dall-e|rerank|video|asr|lyria)(?:[/:_.-]|$)/i.test(
    id,
  )
}
function rate(n: unknown) {
  return typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 100000 ? n : undefined
}
function perMillion(n: unknown) {
  // OpenRouter uses decimal USD strings per token. Move the decimal point
  // before conversion, so 0.00000015 becomes 0.15, not 0.15000000000000002.
  if (typeof n !== 'string' || n.length > 35 || !/^\d+(\.\d+)?$/.test(n)) return
  const [unit, decimal = ''] = n.split('.')
  const text =
    unit + decimal.padEnd(6, '0').slice(0, 6) + (decimal.length > 6 ? '.' + decimal.slice(6) : '')
  return moneyValue(text, 'rate')
}
const textInOut = (i: unknown, o: unknown) =>
  Array.isArray(i) && Array.isArray(o) && i.includes('text') && o.includes('text')
function asOf(now: number) {
  return new Date(now).toISOString().slice(0, 10)
}
export function publicPrices(provider: Provider, data: any, now = Date.now()): Market {
  const offers: Offer[] = []
  const dataset = datasets[provider]
  if (!dataset && provider !== 'openrouter') throw Error('该连接没有公共价格目录')
  const seen = new Set<string>(),
    ambiguous = new Set<string>()
  const add = (id: string, input?: number, output?: number) => {
    if (!identifier(id) || !textModel(id) || input === undefined || output === undefined) return
    if (seen.has(id)) {
      ambiguous.add(id)
      return
    }
    seen.add(id)
    offers.push({
      id,
      input,
      output,
      pricing: { source: provider === 'openrouter' ? 'openrouter' : 'models.dev', asOf: asOf(now) },
    })
  }
  if (provider === 'openrouter') {
    for (const m of Array.isArray(data?.data) ? data.data : []) {
      if (!textInOut(m?.architecture?.input_modalities, m?.architecture?.output_modalities)) continue
      const p = m?.pricing
      if (!p || (p.request != null && p.request !== '0' && p.request !== 0)) continue
      if (p.prompt === '0' && p.completion === '0' && identifier(m.id) && m.id.endsWith(':free'))
        add(m.id, 0, 0)
      else add(m.id, perMillion(p.prompt), perMillion(p.completion))
    }
  } else if (dataset) {
    const source = data?.[dataset]
    if (source?.id === dataset && source?.models && typeof source.models === 'object') {
      for (const [key, model] of Object.entries<any>(source.models)) {
        if (
          key !== model?.id ||
          model?.status === 'deprecated' ||
          !textInOut(model?.modalities?.input, model?.modalities?.output)
        )
          continue
        add(key, rate(model.cost?.input), rate(model.cost?.output))
      }
    }
  }
  const usable = offers.filter((x) => !ambiguous.has(x.id)).slice(0, 1500)
  if (!usable.length) throw Error('目录没有返回可核对的文本模型价格')
  return { provider, offers: usable }
}
export async function readPrices(provider: Provider, transport: Transport = fetch) {
  // No key, model ID, prompt, proxy credentials or project data go to the catalog.
  if (!datasets[provider] && provider !== 'openrouter') throw Error('此连接不使用公共价目表')
  const url =
    provider === 'openrouter' ? 'https://openrouter.ai/api/v1/models' : 'https://models.dev/api.json'
  const signal = AbortSignal.timeout(14000)
  let data
  try {
    data = await boundedJson(
      await transport(url, { method: 'GET', redirect: 'error', credentials: 'omit', signal }),
      16 * 1024 * 1024,
    )
  } catch {
    throw Error(
      signal.aborted ? '查询超时，可继续使用内置价格' : '未能读取公开价格，可离线选择或稍后重试',
    )
  }
  return publicPrices(provider, data)
}

export function accountUrl(provider: Provider, endpoint = '') {
  if (provider === 'compatible') {
    const target = validateEndpoint({ ...defaultProfile('', provider), endpoint, model: 'check' }, true)
    const url = new URL(target)
    if (!url.pathname.endsWith('/chat/completions'))
      throw Error('接口须以 /chat/completions 结尾才能读取模型')
    url.pathname = url.pathname.slice(0, -'/chat/completions'.length) + '/models'
    return url.href
  }
  if (endpoint || !accountEndpoints[provider]) throw Error('此连接不支持读取账号模型')
  return accountEndpoints[provider]!
}
export async function readAccount(
  provider: Provider,
  endpoint: string,
  key: string,
  transport: Transport = fetch,
) {
  const initial = accountUrl(provider, endpoint)
  if (!/^[\x21-\x7e]{1,4096}$/.test(key)) throw Error('请检查 API Key 格式')
  const anthropic = services[provider][2] === 'messages' || provider === 'claudeCode'
  const google = provider === 'gemini'
  const headers: Record<string, string> = anthropic
    ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
    : google
      ? { 'x-goog-api-key': key }
      : { Authorization: 'Bearer ' + key }
  const signal = AbortSignal.timeout(12000)
  const ids = new Set<string>()
  let after = ''
  for (let page = 0; page < 5; page++) {
    const target = new URL(initial)
    if (after) target.searchParams.set(google ? 'pageToken' : 'after_id', after)
    let data
    try {
      const res = await transport(target.href, {
        method: 'GET',
        headers,
        redirect: 'error',
        credentials: 'omit',
        signal,
        cache: 'no-store',
      })
      data = await boundedJson(res)
    } catch (e) {
      const status = String(e).match(/\bHTTP (401|403|404|429)\b/)?.[1]
      if (status === '401' || status === '403')
        throw Error('没有读取模型列表的权限，请核对密钥或直接选择模型')
      if (status === '429') throw Error('查询过于频繁，请稍后重试')
      throw Error(signal.aborted ? '模型列表查询超时' : '无法读取该接口的模型列表，可直接选择或输入 ID')
    }
    const rows = google ? data?.models : data?.data
    if (!Array.isArray(rows)) throw Error('厂商未提供标准模型列表，请手动选择模型')
    for (const row of rows) {
      if (
        google &&
        (!Array.isArray(row?.supportedGenerationMethods) ||
          !row.supportedGenerationMethods.includes('generateContent'))
      )
        continue
      const id = google && typeof row?.name === 'string' ? row.name.replace(/^models\//, '') : row?.id
      if (identifier(id) && textModel(id) && !id.includes(key) && ids.size < 1500) ids.add(id)
    }
    const cursor = google ? data?.nextPageToken : anthropic && data?.has_more ? data?.last_id : undefined
    if (
      !cursor ||
      cursor === after ||
      typeof cursor !== 'string' ||
      cursor.length > 2000 ||
      cursor.includes(key) ||
      ids.size >= 1500
    )
      break
    after = cursor
  }
  if (!ids.size) throw Error('列表中未找到可识别的文本模型，可直接选择或输入 ID')
  return [...ids]
}
