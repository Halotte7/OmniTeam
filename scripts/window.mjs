import { _electron as electron } from 'playwright-core'
import { nativeWindow } from './native-window.mjs'
import { resolve, join } from 'node:path'
import { mkdir, mkdtemp } from 'node:fs/promises'
export async function launch(profile, executablePath) {
  if (process.platform === 'win32' && process.env.OMNI_ELECTRON !== '1') return nativeWindow(profile)
  const exe = (await import('electron')).default
  executablePath ??= exe
  const dir = resolve('.cache')
  await mkdir(dir, { recursive: true })
  profile = profile || (await mkdtemp(join(dir, 'app-')))
  const args = ['--user-data-dir=' + profile, '--force-device-scale-factor=1', '--disable-gpu']
  if (executablePath === exe) args.push(resolve('.'))
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await electron.launch({ executablePath, args, env, timeout: 25000 })
  app.on('console', (msg) => {
    if (msg.type() === 'error') console.log('main', msg.text().slice(0, 300))
  })
  const page = await app.firstWindow({ timeout: 20000 })
  page.on('pageerror', (e) => console.error('renderer error', e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 400))
  })
  await page.waitForSelector('nav', { timeout: 12000 }).catch(async (e) => {
    console.log((await page.locator('body').innerText()).slice(0, 500))
    await app.close()
    throw e
  })
  return { app, page, profile }
}
export const snap = (page, file) =>
  page.screenshot({ path: resolve('.cache/' + file + '.png'), animations: 'disabled' })
export const button = (page, name) => page.getByRole('button', { name, exact: true })

// Never dispatch a quick task when the scenario only requested its preview.
export const reviewOnly = (page) =>
  button(page, '核对本轮')
    .or(button(page, '启动团队').filter({ hasText: '核对并启动' }))
    .click()

// Wait for the resolved IPC state. Passing an async predicate into a renderer
// wait loop can advance on the Promise itself before the state is available.
export async function waitState(page, predicate, ms = 15000) {
  const deadline = Date.now() + ms
  do {
    const s = await page.evaluate(() => window.omni.state())
    if (await predicate(s)) return s
    await page.waitForTimeout(50)
  } while (Date.now() < deadline)
  throw Error('Timed out waiting for the desktop state: ' + String(predicate).slice(0, 120))
}
