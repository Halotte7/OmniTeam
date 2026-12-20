// Non-billable acceptance test for a native Windows build and an installed Codex CLI.
// Only isolated CODEX_HOME paths are used. No login or model calls are started.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { waitState } from './window.mjs'
import { nativeWindow } from './native-window.mjs'

if (process.platform !== 'win32') throw Error('Requires the Windows native host')
const appDir = resolve(
  process.env.OMNI_VERIFY_DIR || join(process.env.LOCALAPPDATA, 'Programs', 'OmniTeam'),
)
const cache = await realpath(tmpdir())
const root = await mkdtemp(join(cache, 'OmniTeam-first-run-'))
const scenarios = [
  ['empty', '需要登录 ChatGPT', '登录 ChatGPT'],
  ['invalid', 'CODEX_HOME 指向的目录不存在或不是文件夹', '独立登录'],
  ['file', 'CODEX_HOME 指向的目录不存在或不是文件夹', '独立登录'],
]
if (process.argv.includes('--without-cli'))
  scenarios.push(['missing', '未找到官方 Codex CLI', '安装说明'])
const draft = '本地启动检查，请保留这份草稿。'
async function check(mode, expected, label) {
  const cli = join(root, mode)
  if (mode === 'empty' || mode === 'missing') await mkdir(cli)
  if (mode === 'file') await writeFile(cli, 'sentinel', { flag: 'wx' })
  process.env.CODEX_HOME = cli
  // Optional on hosts without a per-user fallback in .local, .codex or npm.
  if (mode === 'missing') process.env.PATH = join(process.env.SystemRoot, 'System32')
  const { app, page, profile } = await nativeWindow(undefined, appDir, true)
  try {
    const state = () => page.evaluate(() => window.omni.state())
    const button = (name) => page.getByRole('button', { name, exact: true })
    const goal = page.getByLabel('任务目标', { exact: true })
    page.setDefaultTimeout(12000)
    await waitState(page, (s) => Object.keys(s.status).length > 0)
    const initial = await state()
    assert.equal(initial.projects[0].root, join(profile, 'projects', '我的工作区'))
    assert.equal(initial.profiles.length, 1)
    assert.equal(initial.keys.length + initial.history.length, 0)
    const id = initial.profiles[0].id
    assert.equal(initial.status[id], expected)
    await goal.fill(draft)
    await goal.press('Control+Enter')
    await button(label).waitFor()
    assert.ok(await button(label).isEnabled())
    assert.equal(await button('启动团队').count(), 0)
    assert.equal(await page.locator('dialog[open], .model-pick, .roster-section').count(), 0)
    assert.ok(!(await page.locator('body').innerText()).includes(cli))
    for (const width of [320, 800, 1280]) {
      await page.setViewportSize({ width, height: 740 })
      await page.evaluate(() => document.fonts.ready)
      assert.ok(
        await page.evaluate(() =>
          [...document.querySelectorAll('main,.intro,.compose-tools,.composer')].every(
            (x) => x.scrollWidth <= x.clientWidth + 2,
          ),
        ),
      )
      if (process.argv.includes('--snapshots'))
        await page.screenshot({
          path: resolve('.cache', 'first-' + mode + '-' + width + '.png'),
          scale: 'css',
        })
    }
    if (mode !== 'empty') {
      await button(label).click()
      if (mode === 'missing')
        await page.getByText('https://developers.openai.com/codex/cli/', { exact: true }).waitFor()
      else {
        await button('继续官方登录').waitFor()
        assert.equal(existsSync(join(profile, '.codex-cli')), false)
      }
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
    }
    await button('模型连接').click()
    await button(label).waitFor()
    assert.equal((await button('试运行').count()) + (await button('查询额度').count()), 0)
    for (const op of ['testCodex', 'codexLimits']) {
      await assert.rejects(
        page.evaluate(
          ([op, data]) => window.omni.act(op, data),
          [op, op === 'testCodex' ? { id, consent: true } : id],
        ),
        /先检查 ChatGPT 登录/,
      )
    }
    await button('工作台').click()
    assert.equal(await goal.inputValue(), draft)
    const final = await state()
    assert.ok(!final.connecting && !final.busy)
    assert.equal(final.history.length, 0)
    assert.equal(final.status[id], expected)
    assert.equal(existsSync(join(profile, '.codex-cli')), false)
    if (mode === 'file') assert.equal(await readFile(cli, 'utf8'), 'sentinel')
    if (mode === 'invalid') {
      assert.equal(existsSync(cli), false)
      await mkdir(cli)
      await button('重新检测').click()
      await button('登录 ChatGPT').waitFor()
      assert.equal(await goal.inputValue(), draft)
      assert.equal((await state()).status[id], '需要登录 ChatGPT')
    }
    console.log('OK', mode, label, 'draft preserved, no dispatch, 3 layouts')
  } finally {
    await app.close()
  }
}
try {
  for (const scenario of scenarios) await check(...scenario)
} finally {
  if (dirname(root) === cache && (await realpath(root)) === root)
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
}
