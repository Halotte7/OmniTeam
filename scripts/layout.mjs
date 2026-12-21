import { waitState, reviewOnly } from './window.mjs'
import { nativeWindow } from './native-window.mjs'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { resolve } from 'node:path'

const dir = process.env.OMNI_VERIFY_DIR
const { app, page } = await nativeWindow(undefined, dir, !!dir)
const output = resolve('.cache', 'layout')
await mkdir(output, { recursive: true })
const button = (name) => page.getByRole('button', { name, exact: true })
const issues = []
// Signed-out workspaces offer setup actions instead of a dispatch button.
// Supply only a local model list for the two dialogs that require a connection.
const unexpected = []
const catalog = createServer((req, res) => {
  if (req.method === 'GET' && req.url === '/api/tags')
    return res.end(JSON.stringify({ models: [{ name: 'layout-only' }] }))
  unexpected.push(req.url)
  res.writeHead(404).end()
})
const snap = async (name) => {
  await page.evaluate(() => document.fonts.ready)
  const info = await page.evaluate(() => {
    const wide = [
      ...document.querySelectorAll(
        '.desktop,main,nav,.composer,.summary,.team-trigger,.starters,.tasks,.list-bar,.settings,.modelrow,.intro,.modalbody,dialog,header,.runpage,.work,.rolechoices',
      ),
    ]
      .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2)
      .map((el) => [el.className || el.tagName, el.clientWidth, el.scrollWidth])
    return { width: innerWidth, height: innerHeight, wide }
  })
  if (info.wide.length) issues.push([name, info])
  console.log(name, info.width, info.height, 'overflows', info.wide.length)
  await page.screenshot({ path: resolve(output, name + '.png'), animations: 'disabled', scale: 'css' })
}
const size = async (width, height, dir = 'ltr', zoom = 1) => {
  await page.setViewportSize({ width, height })
  await page.evaluate(
    ({ dir, zoom }) => {
      document.documentElement.dir = dir
      document.documentElement.style.zoom = String(zoom)
      document.querySelector('main').scrollTop = 0
    },
    { dir, zoom },
  )
}
const nav = async (name) => {
  if (!(await button(name).isVisible())) await button('展开导航').click()
  await button(name).click()
}
try {
  page.setDefaultTimeout(6000)
  await waitState(page, (s) => Object.keys(s.status).length > 0)
  for (const [w, h] of [
    [1360, 860],
    [960, 620],
    [800, 675],
    [640, 580],
    [390, 760],
    [320, 650],
  ]) {
    await size(w, h)
    await snap('workspace-' + w)
  }
  await size(1280, 768, 'rtl')
  await snap('workspace-rtl')
  await size(1280, 768, 'ltr', 2)
  await snap('workspace-zoom')
  await size(1280, 800)
  await button('深色模式').click()
  await page.locator('.desktop.dark').waitFor()
  await snap('workspace-dark')
  await nav('模型连接')
  await snap('connections-dark')
  await button('浅色模式').click()
  await page.locator('.desktop:not(.dark)').waitFor()
  await snap('connections')
  await size(320, 660)
  await snap('connections-320')
  await button('添加模型').click()
  await snap('provider-320')
  await button('关闭').click()
  await nav('团队角色')
  await snap('roles-320')
  await size(1280, 800)
  await snap('roles')
  await nav('工作台')
  const long = '非空白'.repeat(15)
  await page.evaluate((n) => window.omni.act('new', n), long)
  await button(long).waitFor()
  await page.getByLabel('任务目标').fill('A'.repeat(5980))
  await size(320, 660)
  await snap('long-320')
  if (!(await button('启动团队').isVisible())) {
    const s = await page.evaluate(() => window.omni.state())
    assert.equal(s.profiles.length, 1)
    assert.equal(s.profiles[0].provider, 'codex')
    assert.notEqual(s.status[s.profiles[0].id], 'ChatGPT 已登录')
    catalog.listen(0, '127.0.0.1')
    await once(catalog, 'listening')
    await page.evaluate(async (localPort) => {
      const [base] = (await window.omni.state()).profiles
      await window.omni.act('model', {
        profile: {
          ...base,
          id: crypto.randomUUID(),
          provider: 'ollama',
          model: 'layout-only',
          localPort,
        },
      })
    }, catalog.address().port)
  }
  await reviewOnly(page)
  await snap('confirm-320')
  await button('关闭').click()
  await button('调整本轮团队').click()
  await snap('team-320')
  await button('关闭').click()
  await page.keyboard.press('Control+k')
  await snap('search-320')
  await button('关闭').click()
  assert.deepEqual(issues, [])
  assert.deepEqual(unexpected, [])
  assert.equal(await page.evaluate(async () => (await window.omni.state()).history.length), 0)
} finally {
  if (catalog.listening) {
    catalog.close()
    catalog.closeAllConnections()
  }
  await app.close()
}
