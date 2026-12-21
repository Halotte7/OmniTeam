import { hasRates, portNumber, services, type Profile, type Receipt } from '../shared'
import { maxOutput, ConnectionBlocked, CredentialBlocked, RetryLater } from '../core/router'
import { readLocalStream } from './local-stream'
export type Transport = (url: string, init: RequestInit) => Promise<Response>
function loopback(port: number | undefined, method: 'show' | 'tags' | 'chat') {
  return 'http://127.0.0.1:' + portNumber.parse(port ?? 11434) + '/api/' + method
}
const cloudTag = /(?:[:@-]cloud)(?:$|[:@-])/i
export function validateEndpoint(p: Profile, saving = false) {
  const [name, billing, format, base] = services[p.provider]
  if (p.provider === 'zcode' && p.model) throw Error('请直接在 Zcode 中设置模型')
  if (
    billing === 'api' &&
    !hasRates(p) &&
    !(saving && p.input === null && p.output === null && !p.pricing)
  )
    throw Error('请先匹配模型价格，或填写完整单价')
  if ((billing === 'local' || billing === 'api') && !p.model) throw Error('请填写模型 ID')
  if (billing === 'local' && cloudTag.test(p.model)) throw Error('这里只允许使用 Ollama 本地模型')
  if (p.provider === 'compatible') {
    let u: URL
    try {
      u = new URL(p.endpoint)
    } catch {
      throw Error('请输入完整的 HTTPS 接口地址')
    }
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash)
      throw Error('自定义服务只允许无凭据、无查询参数的 HTTPS 地址')
    return u.href
  }
  if (p.endpoint) throw Error(name + ' 使用固定官方地址')
  if (p.provider === 'ollama') return loopback(p.localPort, 'chat')
  return format === 'gemini' ? base + encodeURIComponent(p.model) + ':generateContent' : base
}
export function payload(p: Profile, prompt: string, key?: string) {
  const [, billing, fmt] = services[p.provider]
  const url = validateEndpoint(p)
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (billing === 'api' && !key) throw Error('请在模型设置中保存密钥')
  const model = p.model
  const messages = [{ role: 'user', content: prompt }]
  let body: Record<string, unknown>
  switch (fmt) {
    case 'messages':
      headers['anthropic-version'] = '2023-06-01'
      headers['x-api-key'] = key!
      body = { model, messages, max_tokens: maxOutput }
      break
    case 'gemini':
      headers['x-goog-api-key'] = key!
      body = {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: maxOutput, responseMimeType: 'application/json' },
      }
      break
    case 'ollama':
      body = {
        model,
        messages,
        format: 'json',
        stream: true,
        options: { num_predict: maxOutput, num_ctx: 16384, temperature: 0 },
      }
      break
    case 'responses':
      headers.Authorization = 'Bearer ' + key
      body = { model, input: prompt, store: false, max_output_tokens: maxOutput }
      break
    case 'chat':
      headers.Authorization = 'Bearer ' + key
      body = { model, messages, stream: false, max_tokens: maxOutput }
      break
    default:
      throw Error('此模型需要 CLI 适配器')
  }
  return { url, headers, body }
}
export const numeric = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined
export function parseResponse(p: Profile, b: any): Receipt {
  const fmt = services[p.provider][2],
    u = b.usage ?? {},
    g = b.usageMetadata ?? {}
  let text: string | undefined,
    input = numeric(u.input_tokens ?? u.prompt_tokens),
    output = numeric(u.output_tokens ?? u.completion_tokens)
  let cached = numeric(u.input_tokens_details?.cached_tokens ?? u.prompt_tokens_details?.cached_tokens)
  if (p.provider === 'deepseek') cached ??= numeric(u.prompt_cache_hit_tokens)
  if (fmt === 'responses')
    text = b.output
      ?.filter((o: any) => o.type === 'message')
      .flatMap((m: any) => m.content)
      .filter((c: any) => c.type === 'output_text')
      .map((c: any) => c.text)
      .join('')
  if (fmt === 'chat') text = b.choices?.[0]?.message?.content
  if (fmt === 'messages') {
    text = b.content
      ?.filter((c: any) => c.type === 'text')
      .map((c: any) => c.text)
      .join('')
    cached = numeric(u.cache_read_input_tokens)
    if (input != null) input += (cached ?? 0) + (numeric(u.cache_creation_input_tokens) ?? 0)
  }
  if (fmt === 'gemini') {
    text = b.candidates?.[0]?.content?.parts
      ?.filter((c: any) => !c.thought)
      .map((c: any) => c.text)
      .join('')
    input = numeric(g.promptTokenCount)
    output = numeric(g.candidatesTokenCount)
    if (output != null) output += numeric(g.thoughtsTokenCount) ?? 0
    cached = numeric(g.cachedContentTokenCount)
  }
  if (fmt === 'ollama') {
    text = b.message?.content
    input = numeric(b.prompt_eval_count)
    output = numeric(b.eval_count)
  }
  if (typeof text !== 'string' || !text.trim()) throw Error('服务没有返回正文，请检查模型或输出长度')
  const actualUsd =
    fmt === 'chat' && p.provider === 'compatible' ? numeric(u.actual_cost_usd) : undefined
  return {
    text: text.replace(/^\s*<think>[\s\S]*?<\/think>/i, '').trim(),
    input,
    output,
    cached,
    actualUsd,
    model: typeof b.model === 'string' ? b.model.slice(0, 100) : undefined,
  }
}
// RFC 9110 §10.2.3. Unreasonably long intervals are not shortened and retried.
export function retryMs(value: string | null, now = Date.now()) {
  const input = value?.trim() || ''
  const ms = /^\d+$/.test(input) ? Number(input) * 1000 : Date.parse(input) - now
  return Number.isNaN(ms) ? 2000 : Math.max(750, ms)
}
export async function boundedJson(res: Response, maxBytes = 2_000_000) {
  if (!res.ok) {
    await res.body?.cancel()
    const reason =
      (
        {
          401: '认证失败',
          402: '请检查服务商账户余额或付费权限，调整本轮预算不会充值',
          403: '无权限',
          404: '模型或接口不存在',
          429: '调用频率或用量受限',
        } as Record<number, string>
      )[res.status] ?? '请求失败'
    const message = 'HTTP ' + res.status + ' · ' + reason
    if (res.status === 401 || res.status === 402) throw new CredentialBlocked(message)
    if (res.status === 403 || res.status === 404) throw new ConnectionBlocked(message)
    if ([429, 502, 503, 504].includes(res.status)) {
      const ms = retryMs(res.headers.get('retry-after'))
      if (ms > 90000) throw new ConnectionBlocked(message + '，服务要求稍后重试，本轮停止使用这条连接')
      throw new RetryLater(message, ms)
    }
    throw Error(message)
  }
  const reader = res.body?.getReader()
  if (!reader) throw Error('响应为空')
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.length
    if (size > maxBytes) {
      await reader.cancel()
      throw Error('响应过大')
    }
    chunks.push(value)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw Error('服务响应不是有效 JSON')
  }
}
export async function callHttp(
  p: Profile,
  prompt: string,
  key: string | undefined,
  signal: AbortSignal,
  transport: Transport = fetch,
  shape?: Record<string, unknown>,
  brief = false,
  report?: (bytes: number) => void,
) {
  const { url, headers, body } = payload(p, prompt, key)
  if (p.provider === 'deepseek' && shape && /\bJSON\b/i.test(prompt)) {
    body.response_format = { type: 'json_object' }
  }
  if (p.provider === 'ollama') {
    // A loopback Ollama daemon can also proxy cloud aliases. Verify before sending any context.
    const info = await boundedJson(
      await transport(loopback(p.localPort, 'show'), {
        method: 'POST',
        headers,
        signal,
        redirect: 'error',
        body: JSON.stringify({ model: p.model }),
      }),
    )
    if (!info?.details?.family || info.remote_host || info.remote_model)
      throw Error('无法确认模型在本地运行，已阻止发送')
    if (shape) body.format = shape
    // Simple peer replies should finish well before a full file proposal.
    // Individual models can otherwise spend the whole timeout repeating text.
    const options = body.options as Record<string, number>
    if (brief) options.num_predict = 768
    options.repeat_penalty = 1.08
    if (p.localThreads) options.num_thread = p.localThreads
  }
  const res = await transport(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
    redirect: 'error',
  })
  const streaming =
    res.ok &&
    p.provider === 'ollama' &&
    /^application\/(?:x-)?ndjson\b/i.test(res.headers.get('content-type') ?? '')
  const result = streaming ? await readLocalStream(res, report) : await boundedJson(res)
  if (
    p.provider === 'ollama' &&
    (result?.done === false || result?.done_reason === 'length' || result?.error)
  )
    throw Error('本地模型未完整返回结果')
  return parseResponse(p, result)
}
export async function listLocal(transport: Transport = fetch, port?: number) {
  const data = await boundedJson(
    await transport(loopback(port, 'tags'), {
      signal: AbortSignal.timeout(3000),
      redirect: 'error',
    }),
  )
  return (data.models as { name: string; remote_host?: string; remote_model?: string }[])
    .filter(
      (m) => typeof m.name === 'string' && !cloudTag.test(m.name) && !m.remote_host && !m.remote_model,
    )
    .map((m) => m.name)
}
