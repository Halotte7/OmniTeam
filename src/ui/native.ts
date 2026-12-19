import type { Bridge } from '../shared'
declare global {
  interface Window {
    chrome: {
      webview: {
        postMessage: (x: unknown) => void
        addEventListener: (kind: 'message', cb: (e: MessageEvent) => void) => void
      }
    }
  }
}
const host = window.chrome.webview
let nextId = 0
const listeners = new Set<() => void>()
const pending = new Map<number, (m: any) => void>()
host.addEventListener('message', ({ data: m }) => {
  if (m.cmd === 'refresh') for (const listener of listeners) listener()
  if (m.cmd === 'response') {
    pending.get(m.seq)?.(m)
    pending.delete(m.seq)
  }
})
const act: Bridge['act'] = (op, data) =>
  new Promise((resolve, reject) => {
    const seq = ++nextId
    const timer = setTimeout(() => {
      pending.delete(seq)
      reject(Error('后台未响应，请检查任务状态'))
    }, 125000)
    pending.set(seq, (m) => {
      clearTimeout(timer)
      if (m.ok) resolve(m.value)
      else reject(Error(m.error))
    })
    host.postMessage({ seq, op, data })
  })
const bridge: Bridge = {
  act,
  state: () => act('state'),
  onChange(fn) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  },
}
Object.defineProperty(window, 'omni', { value: Object.freeze(bridge) })
document.documentElement.classList.add('windows')
