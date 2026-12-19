import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { launch, snap, button } from './window.mjs'

// Disposable contract fixture for the external Ollama service. Never bundled.
const mock = createServer(async (req, res) => {
  if (req.url === '/api/show') return res.end(JSON.stringify({ details: { family: 'fixture' } }))
  if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'fixture' }] }))
  let body = ''
  for await (const b of req) body += b
  const text = JSON.parse(body).messages[0].content
  const send = (data) => {
    if (!res.destroyed)
      res.end(
        JSON.stringify({
          message: { content: JSON.stringify(data) },
          prompt_eval_count: 7,
          eval_count: 3,
        }),
      )
  }
  if (text.includes('Independently verify'))
    return send({ approved: true, feedback: 'ok', delivery: 'check', memory: 'next run' })
  if (text.includes('Plan the smallest'))
    return send({
      strategy: 'plan',
      jobs: [{ id: 'a', role: 'developer', task: 'write', deps: [], level: 1 }],
    })
  setTimeout(
    () => send({ message: 'proposal', files: [{ path: 'readme.md', content: 'reviewed' }] }),
    1200,
  )
})
await new Promise((r, j) => mock.once('error', j).listen(0, '127.0.0.1', r))
let app
try {
  const session = await launch()
  app = session.app
  const { page, profile } = session
  page.setDefaultTimeout(6000)
  const state = () => page.evaluate(() => window.omni.state())
  const act = (type, data) => page.evaluate(([op, d]) => window.omni.act(op, d), [type, data])
  const check = async (label) => {
    assert.equal(await page.locator('.toast').count(), 0, label)
    console.log('OK', label)
  }
  await button(page, '我的工作区').click()
  await button(page, '新建项目').click()
  await page.getByPlaceholder('例如 社区图书馆').fill('集成验收')
  await button(page, '创建项目').click()
  await button(page, '集成验收').waitFor()
  const root = (await state()).projects[0].root
  assert.ok(root.startsWith(profile))
  await writeFile(join(root, 'input.txt'), '本地输入')
  await button(page, '共享文件').click()
  await page.getByText('input.txt', { exact: true }).check()
  await page.locator('dialog .primary').click()
  await check('project and selective context')
  await button(page, '项目记忆').click()
  await page.getByRole('textbox', { name: '集成验收' }).fill('记忆持久化')
  await button(page, '保存记忆').click()
  await button(page, '已同步').waitFor()
  await button(page, '团队角色').click()
  await button(page, '新建角色').click()
  await page.locator('dialog input[type=text],dialog input:not([type])').first().fill('校对')
  await page.locator('dialog textarea').fill('校验中文标点')
  await button(page, '保存角色').click()
  await page.getByText('校对', { exact: false }).first().waitFor()
  await check('persisted roles and memory')
  await button(page, '模型连接').click()
  await button(page, '添加模型').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByPlaceholder('填写服务商模型 ID').fill('unit-api')
  const fixtureKey = 'dummy-value-integration-864236'
  await dialog.locator('input[type=password]').fill(fixtureKey)
  await dialog.locator('input[type=number]').nth(0).fill('1')
  await dialog.locator('input[type=number]').nth(1).fill('2')
  await button(page, '保存连接').click()
  await page.getByRole('heading', { name: 'OpenAI / unit-api' }).waitFor()
  const snapshot = await state()
  assert.ok(!JSON.stringify(snapshot).includes(fixtureKey))
  assert.equal(snapshot.keys.length, 1)
  const dbPath = join(profile, 'omniteam.db')
  for (const path of [dbPath, dbPath + '-wal'])
    if (existsSync(path)) assert.equal((await readFile(path)).includes(fixtureKey), false)
  await check('encrypted test credential, no plaintext in state, DB or WAL')
  for (const p of snapshot.profiles) await act('remove', p.id)
  await button(page, '添加模型').click()
  await dialog.locator('select').first().selectOption('ollama')
  await dialog.getByLabel('Ollama 本机端口').fill(String(mock.address().port))
  await button(page, '读取本地模型').click()
  await page.waitForFunction(() => document.querySelector('input[list=local]')?.value === 'fixture')
  await button(page, '保存连接').click()
  await page.getByRole('heading', { name: 'Ollama / fixture' }).waitFor()
  await button(page, '工作台').click()
  assert.equal(
    await page.getByText('input.txt ×', { exact: true }).count(),
    1,
    'Keep the selected file through settings navigation',
  )
  const panelPromise = app.waitForEvent('window')
  await button(page, '悬浮挂件').click()
  const panel = await panelPromise
  panel.setDefaultTimeout(6000)
  await panel.waitForSelector('.monitor')
  if (app.evaluate)
    assert.equal(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some((w) => w.isAlwaysOnTop()),
      ),
      true,
    )
  const width = await page.evaluate(() => innerWidth)
  await panel.getByTitle('放大').click()
  await page.waitForFunction(async () => (await window.omni.state()).scale > 1)
  assert.equal(await page.evaluate(() => innerWidth), width)
  const run = async () => {
    await page.getByLabel('任务目标').fill('文件测试')
    await button(page, '启动团队').click()
    await page.getByLabel('仅限本地', { exact: false }).check()
    await button(page, '确认并运行').click()
    await panel.getByText('合作中').waitFor()
  }
  await run()
  await panel.getByTitle('暂停派发').click()
  await panel.getByText('已暂停').waitFor()
  await panel.getByTitle('折叠').click()
  await panel.waitForSelector('.mini')
  await panel.getByTitle('紧急停止').click()
  await page.locator('.pill.stopped').waitFor()
  assert.equal(existsSync(join(root, 'readme.md')), false)
  await check('always-on-top, zoom, pause, collapse and emergency stop')
  await panel.getByTitle('展开').click()
  await button(page, '复用任务').click()
  await run()
  await panel.getByTitle('暂停派发').click()
  await page.locator('.pill.paused').waitFor()
  await button(page, '恢复').click()
  await page.locator('.pill.approval').waitFor({ timeout: 15000 })
  await page.waitForSelector('pre .added')
  await snap(page, 'review-smoke')
  assert.equal(existsSync(join(root, 'readme.md')), false)
  const limited = await panel.evaluate(() => window.omni.state())
  assert.equal(limited.history.length + limited.projects.length + limited.profiles.length, 0)
  assert.equal(limited.run.changes.length, 0)
  assert.equal(limited.run.spec.localOnly, true)
  assert.ok(!JSON.stringify(limited).includes('记忆持久化'))
  await assert.rejects(
    panel.evaluate(async (runId) => window.omni.act('approve', { runId, accept: true }), limited.run.id),
    /监视器无此权限/,
  )
  assert.equal(existsSync(join(root, 'readme.md')), false)
  await check('limited monitor payload, denied monitor approval and review before write')
  await button(page, '深色模式').click()
  await page.locator('.desktop.dark').waitFor()
  await app.close()
  app = null
  const restart = await launch(profile)
  app = restart.app
  const p = restart.page
  p.setDefaultTimeout(7000)
  await p.locator('.pill.approval').waitFor()
  await p.locator('.desktop.dark').waitFor()
  await p.screenshot({ path: '.cache/layout-dark-approval.png', scale: 'css' })
  await button(p, '浅色模式').click()
  await button(p, '任务分工').click()
  await p.locator('.job').first().waitFor()
  assert.equal(await p.locator('.job').count(), 1)
  assert.match(await p.locator('.job').innerText(), /独立任务/)
  await button(p, '查看交接').click()
  assert.equal(await p.getByLabel('按子任务筛选').inputValue(), 'a')
  await p.getByLabel('显示路由和调用回执').check()
  await p.locator('.event.usage').waitFor()
  assert.ok((await p.locator('.event').allInnerTexts()).every((t) => t.includes('a')))
  await button(p, '文件变更 1').click()
  console.log('OK real assignment metadata, per-job handoff and receipt filters')
  await button(p, '批准写入').click()
  await button(p, '确认写入').click()
  await p.locator('.pill.done').waitFor()
  assert.equal(await readFile(join(root, 'readme.md'), 'utf8'), 'reviewed')
  const after = await p.evaluate(() => window.omni.state())
  assert.equal(after.projects[0].memory, '记忆持久化')
  assert.equal(after.roles.length, 8)
  assert.equal(after.history.length, 2)
  assert.equal(after.keys.length, 0)
  console.log('OK restart restores pending approval, writes exact file, retains memory and roles')
  await p.keyboard.press('Control+k')
  const search = p.getByRole('searchbox')
  await search.fill('check')
  await button(p, '已完成').click()
  await p.locator('.taskresult').first().waitFor()
  assert.equal(await p.locator('.taskresult').count(), 1)
  await search.press('Enter')
  await p.locator('dialog').waitFor({ state: 'detached' })
  await button(p, '继续协作').click()
  await p.locator('.reference button').first().click()
  assert.equal(await p.locator('.excerpt').innerText(), 'check')
  await button(p, '保留').click()
  await button(p, '调整本轮团队').click()
  await button(p, '指定范围').click()
  const roles = p.locator('.rolechoices input:checked')
  const total = await roles.count()
  assert.ok(total >= 5)
  await roles.last().uncheck()
  await button(p, '确定 · ' + (total - 1)).click()
  await p.getByLabel('任务目标').fill('继续测试')
  await button(p, '启动团队').click()
  const scope = await p.locator('dialog').innerText()
  assert.match(scope, /共享 0 个文件/)
  assert.match(scope, /只读/)
  assert.match(scope, /候选成员/)
  assert.ok(!scope.includes('及项目记忆'))
  assert.ok(!scope.includes('记忆持久化'))
  assert.match(scope, /不使用付费 API/)
  assert.ok(await p.getByLabel('仅限本地', { exact: false }).isChecked())
  await button(p, '关闭').click()
  await button(p, '移除上轮引用').click()
  assert.equal(await p.locator('.reference').count(), 0)
  const payload = {
    spec: { ...after.run.spec, reference: { runId: after.run.id, text: 'changed' } },
    project: after.projectId,
    models: [after.profiles[0].id],
    consent: false,
  }
  await assert.rejects(
    p.evaluate((x) => window.omni.act('start', x), payload),
    /交付结果已不可用/,
  )
  console.log('OK search, scoped follow-up, one-run role pool and tampered reference rejection')
} finally {
  if (app) await app.close().catch(() => {})
  mock.closeAllConnections()
  mock.close()
}
