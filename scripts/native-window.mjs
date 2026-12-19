import { chromium } from 'playwright-core'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { createServer } from 'node:net'
import { resolve, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'
export async function nativeWindow(profile) {
  const cache = resolve('.cache')
  await mkdir(cache, { recursive: true })
  profile = profile || (await mkdtemp(join(cache, 'host-')))
  const socket = createServer()
  socket.listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const port = socket.address().port
  await new Promise((r) => socket.close(r))
  const external = process.env.OMNI_NODE_HOST === '1'
  const child = spawn(
    external ? process.execPath : resolve('release/debug/OmniTeam.exe'),
    external ? [resolve('release/debug/worker.cjs'), '--desktop'] : [],
    {
      windowsHide: true,
      env: {
        ...process.env,
        OMNI_TEST_DATA: profile,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port,
      },
    },
  )
  const stop = async () => {
    if (child.exitCode == null) {
      const closed = once(child, 'exit')
      child.kill()
      await closed
    }
    await delay(550)
  }
  try {
    let version
    for (let i = 0; i < 180; i++) {
      if (child.exitCode != null) throw Error('Native launch failed: ' + child.exitCode)
      try {
        const r = await fetch('http://127.0.0.1:' + port + '/json/version', {
          signal: AbortSignal.timeout(500),
        })
        version = await r.json()
        if (version.webSocketDebuggerUrl) break
      } catch {}
      await delay(125)
    }
    if (!version?.webSocketDebuggerUrl) throw Error('No WebView2 diagnostics endpoint')
    const browser = await chromium.connectOverCDP(version.webSocketDebuggerUrl)
    const context = browser.contexts()[0]
    async function view(key) {
      for (let i = 0; i < 200; i++) {
        const page = context
          .pages()
          .find((p) => p.url().includes('https://' + key + '.omniteam.invalid/'))
        if (page) {
          page.on('pageerror', (e) => console.error(e.message))
          await page.waitForSelector(key === 'workspace' ? 'nav' : '.monitor', { timeout: 10000 })
          return page
        }
        await delay(100)
      }
      throw Error('Window missing: ' + key)
    }
    const page = await view('workspace')
    const app = {
      waitForEvent: () => view('monitor'),
      close: async () => {
        await browser.close().catch(() => {})
        await stop()
      },
    }
    return { app, page, profile }
  } catch (e) {
    await stop()
    throw e
  }
}
