import { createInterface } from 'node:readline'
import { isAbsolute, join } from 'node:path'
import { spawn } from 'node:child_process'
import {
  initService,
  dispatch,
  snapshot,
  closeDatabase,
  shutdown,
  widgetClosed,
  active,
} from './service'
const view =
  process.argv[2] === '--desktop'
    ? spawn(join(__dirname, 'OmniTeam.exe'), ['--view'], { stdio: 'pipe', windowsHide: true })
    : undefined
const output = view?.stdin ?? process.stdout
const write = (data: unknown) => output.write(JSON.stringify(data) + '\n')
let n = 0,
  show = false,
  exiting = false
const replies = new Map<number, (x: any) => void>()
function native(cmd: string, value?: string) {
  return new Promise<string>((resolve, reject) => {
    const seq = ++n
    const timer = setTimeout(() => {
      replies.delete(seq)
      reject(Error('系统请求超时'))
    }, 120000)
    replies.set(seq, (r) => {
      clearTimeout(timer)
      if (r.error) reject(Error('系统操作失败，请检查系统权限'))
      else resolve(r.value)
    })
    write({ cmd, seq, value })
  })
}
function exit() {
  closeDatabase()
  process.exit(0)
}
function stop() {
  if (exiting) return
  exiting = true
  if (!shutdown()) exit()
  setTimeout(exit, 3500).unref()
}
let initialized = false
function start(dir: string, proxy: string) {
  if (!isAbsolute(dir) || initialized) throw Error('Invalid worker initialization')
  initService({
    home: dir,
    proxy: /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(proxy) ? proxy : undefined,
    notify: () => write({ cmd: 'refresh', active: active() }),
    display(type, small, scale) {
      if (type === 'widget') show = !show
      write({ cmd: 'window', type, small, scale, show })
      return show
    },
    open: async () => (await native('browse')) || undefined,
    reveal: (dir) => native('reveal', dir),
    encrypt: async (key) => Buffer.from(await native('protect', key), 'base64'),
    decrypt: (buf) => native('unprotect', buf.toString('base64')),
    failure: () => write({ cmd: 'failure' }),
    finished: () => {
      if (exiting) exit()
    },
  })
  initialized = true
  write({ cmd: 'ready' })
}
if (!view) start(process.argv[2], process.argv[3])
const input = createInterface({ input: view?.stdout ?? process.stdin, crlfDelay: Infinity })
input.on('line', async (line) => {
  let m
  try {
    m = JSON.parse(line)
    if (view && m.cmd === 'init' && !initialized) {
      start(m.home, m.proxy)
      return
    }
    if (m.cmd === 'exit') {
      stop()
      return
    }
    if (m.cmd === 'closed') {
      show = false
      widgetClosed()
      return
    }
    if (m.cmd === 'reply') {
      replies.get(m.seq)?.(m)
      replies.delete(m.seq)
      return
    }
    if (m.cmd !== 'ui' || !Number.isSafeInteger(m.request?.seq)) return
    const { seq, op, data } = m.request
    const response =
      op === 'state' ? { ok: true, value: snapshot(m.panel) } : await dispatch(m.panel, op, data)
    write({ cmd: 'response', panel: m.panel, seq, ...response })
  } catch {
    write({
      cmd: 'response',
      panel: m?.panel,
      seq: m?.request?.seq,
      ok: false,
      error: '本地服务处理失败',
    })
  }
})
input.on('close', stop)
output.on('error', stop)
