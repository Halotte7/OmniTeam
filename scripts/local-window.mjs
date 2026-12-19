import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { nativeWindow } from './native-window.mjs'

const model = process.argv[2]
if (!model) throw Error('Provide an installed Ollama model id')
const { app, page, profile } = await nativeWindow()
const button = (name) => page.getByRole('button', { name, exact: true })
const state = () => page.evaluate(() => window.omni.state())
try {
  page.setDefaultTimeout(12000)
  const initial = await state()
  const root = initial.projects[0].root
  assert.ok(root.startsWith(profile))
  for (const p of initial.profiles) await page.evaluate((id) => window.omni.act('remove', id), p.id)
  await page.getByRole('navigation').getByRole('button', { name: '模型连接', exact: true }).click()
  await button('添加模型').click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('select').first().selectOption('ollama')
  await button('读取本地模型').click()
  await page.locator('#local option').first().waitFor({ state: 'attached' })
  await dialog.getByPlaceholder('填写服务商模型 ID').fill(model)
  await button('保存连接').click()
  await page.getByText('本地模型可用', { exact: true }).waitFor()
  await button('工作台').click()
  const panelPromise = app.waitForEvent('window')
  await button('悬浮挂件').click()
  const panel = await panelPromise
  await page
    .getByLabel('任务目标')
    .fill(
      'Assign a single Developer to create a UTF-8 plain text file greeting.txt containing only the following 14 characters, without quotes or punctuation. No other files. Exact content follows.\nHello OmniTeam',
    )
  await button('启动团队').click()
  await button('确认并运行').click()
  await page.locator('.pill.approval,.pill.failed').waitFor({ timeout: 260000 })
  const run = (await state()).run
  console.log(
    run.stage,
    run.calls,
    run.events
      .filter((e) => e.charge)
      .map((e) => [e.from, e.charge.billing, e.charge.input, e.charge.output]),
  )
  assert.equal(run.stage, 'approval', run.error)
  assert.ok(run.events.filter((e) => e.charge).every((e) => e.charge.billing === 'local'))
  assert.equal(existsSync(join(root, 'greeting.txt')), false)
  assert.deepEqual(
    run.changes.map((c) => c.path),
    ['greeting.txt'],
  )
  assert.equal(run.changes[0].content.trim(), 'Hello OmniTeam')
  await panel.getByText('待批准', { exact: true }).waitFor()
  const panelState = await panel.evaluate(() => window.omni.state())
  assert.equal(panelState.run.changes.length + panelState.history.length + panelState.projects.length, 0)
  await assert.rejects(
    panel.evaluate((id) => window.omni.act('approve', { runId: id, accept: true }), run.id),
    /监视器无此权限/,
  )
  await button('批准写入').click()
  await button('确认写入').click()
  await page.locator('.pill.done').waitFor()
  assert.equal(await readFile(join(root, 'greeting.txt'), 'utf8'), run.changes[0].content)
  console.log('OK native WebView2 host, real Ollama inference, denied monitor approval, exact write')
} finally {
  await app.close()
}
