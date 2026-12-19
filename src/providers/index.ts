import { services, type Profile, type Receipt } from '../shared'
import { callCli } from './cli'
import { callHttp, type Transport } from './http'
export type Invoke = (
  p: Profile,
  prompt: string,
  signal: AbortSignal,
  shape?: Record<string, unknown>,
) => Promise<Receipt>
export function providers(
  secret: (id: string) => Promise<string | undefined>,
  transport?: Transport,
  proxy?: string,
  dataRoot?: string,
): Invoke {
  return async (p, prompt, signal, shape) => {
    const key = services[p.provider][1] === 'api' ? await secret(p.id) : undefined
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(240000)])
    try {
      const result = await (services[p.provider][3] || p.provider === 'compatible'
        ? callHttp(p, prompt, key, timeout, p.provider === 'ollama' ? fetch : transport, shape)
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
