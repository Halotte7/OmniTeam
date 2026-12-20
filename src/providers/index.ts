import { Agent } from 'undici'
import { services, type Profile, type Receipt } from '../shared'
import { callCli } from './cli'
import { callHttp, type Transport } from './http'
export type Invoke = (
  p: Profile,
  prompt: string,
  signal: AbortSignal,
  shape?: Record<string, unknown>,
  timeoutMinutes?: 4 | 10 | 20,
  brief?: boolean,
  report?: (bytes: number) => void,
) => Promise<Receipt>
// Node's default HTTP/1.1 header and body idle limits are five minutes.
// The signal still enforces the smaller per-call limit across all steps,
// including /show and /chat. Do not mutate the process-wide dispatcher.
let longRequests: Agent | undefined
const extendedFetch: Transport = (url, init) => {
  longRequests ??= new Agent({ headersTimeout: 1_200_000, bodyTimeout: 1_200_000 })
  const options = { ...init, dispatcher: longRequests }
  return fetch(url, options)
}

export function providers(
  secret: (id: string) => Promise<string | undefined>,
  transport?: Transport,
  proxy?: string,
  dataRoot?: string,
): Invoke {
  return async (p, prompt, signal, shape, timeoutMinutes = 4, brief, report) => {
    const key = services[p.provider][1] === 'api' ? await secret(p.id) : undefined
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(timeoutMinutes * 60_000)])
    const native = timeoutMinutes > 4 ? extendedFetch : fetch
    try {
      const result = await (services[p.provider][3] || p.provider === 'compatible'
        ? callHttp(
            p,
            prompt,
            key,
            timeout,
            p.provider === 'ollama' ? native : (transport ?? native),
            shape,
            brief,
            report,
          )
        : callCli(p, prompt, key, timeout, proxy, dataRoot))
      if (key && JSON.stringify(result).includes(key)) throw Error('响应包含密钥，已丢弃')
      return result
    } catch (e) {
      if (timeout.aborted) throw Error(signal.aborted ? '已取消' : '请求超时')
      if (key && String(e).includes(key)) throw Error('模型请求失败')
      throw e
    }
  }
}
