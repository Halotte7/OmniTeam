import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { waitState, reviewOnly } from './window.mjs'
import { nativeWindow } from './native-window.mjs'

const model = process.argv[2]
if (!model) throw Error('Provide an installed Ollama model id')
const fromMemory = process.argv.includes('--from-memory')
const port = Number(process.env.OMNI_OLLAMA_PORT || 11434)
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535)
const dir = process.env.OMNI_VERIFY_DIR
const { app, page, profile } = dir
  ? await nativeWindow(undefined, resolve(dir), true)
  : await nativeWindow()
const button = (name) => page.getByRole('button', { name, exact: true })
const state = () => page.evaluate(() => window.omni.state())
try {
  page.setDefaultTimeout(30000)
  const initial = await state()
  const root = initial.projects[0].root
  assert.equal(root, join(profile, 'projects', '我的工作区'))
  assert.equal(initial.history.length + initial.keys.length, 0)
  const act = (op, data) => page.evaluate(([op, data]) => window.omni.act(op, data), [op, data])
  if (fromMemory) {
    const notes = [
      { kind: 'term', text: 'ORBIT = 星环' },
      { kind: 'decision', text: '星环的正式问候语为 Hello OmniTeam' },
      { kind: 'decision', text: '星环旧问候语为 Internal Welcome', manual: true },
      { kind: 'fact', text: '仓库周六不开放。' },
    ]
    for (const [version, edit] of notes.entries())
      await act('memory', { project: initial.projectId, version, edit: { action: 'create', ...edit } })
  }
  for (const p of initial.profiles) await page.evaluate((id) => window.omni.act('remove', id), p.id)
  await page.getByRole('navigation').getByRole('button', { name: '模型连接', exact: true }).click()
  await button('添加模型').click()
  const dialog = page.getByRole('dialog')
  await button('本地').click()
  await page.getByLabel('Ollama 本机端口').fill(String(port))
  await page.waitForFunction(
    (id) =>
      document.querySelector('[aria-label="模型 ID"]')?.value === id ||
      [...document.querySelectorAll('[role=option]')].some((n) => n.getAttribute('aria-label') === id),
    model,
  )
  if ((await page.getByLabel('模型 ID', { exact: true }).inputValue()) !== model)
    await page.getByRole('option', { name: model, exact: true }).click()
  await page.locator('.connection-advanced summary').click()
  await page.getByLabel('CPU 线程').selectOption('4')
  await button('保存连接').click()
  await waitState(
    page,
    (s) =>
      s.profiles.length === 1 &&
      s.profiles[0].provider === 'ollama' &&
      s.status[s.profiles[0].id] === '本地模型可用',
  )
  await button('工作台').click()
  const panelPromise = app.waitForEvent('window')
  await button('悬浮挂件').click()
  const panel = await panelPromise
  await page
    .getByLabel('任务目标')
    .fill(
      fromMemory
        ? '从已授权的项目记忆中找到 ORBIT 的正式问候语。只交付一个文本文件 greeting.txt，内容仅为问候语原文，保留大小写与空格，不要添加标点、引号或解释。'
        : 'Assign a single Developer to create a UTF-8 plain text file greeting.txt containing only the following 14 characters, without quotes or punctuation. No other files. Exact content follows.\nHello OmniTeam',
    )
  await reviewOnly(page)
  if (fromMemory) {
    await dialog.locator('.shared-content summary').click()
    const consent = await dialog.innerText()
    assert.match(consent, /ORBIT = 星环/)
    assert.match(consent, /Hello OmniTeam/)
    assert.doesNotMatch(consent, /Internal Welcome|仓库周六/)
    console.log('OK memory scope: alias + current greeting, no private or unrelated notes')
  }
  await button('确认并运行').click()
  let count = 0
  const { run } = await waitState(
    page,
    (s) => {
      if (s.run && s.run.calls !== count) {
        count = s.run.calls
        console.log('dispatch', count, s.run.stage)
      }
      return !s.busy && s.run
    },
    900000,
  )
  console.log(
    run.stage,
    run.calls,
    run.events
      .filter((e) => e.charge)
      .map((e) => [e.from, e.charge.billing, e.charge.input, e.charge.output]),
  )
  if (run.stage !== 'approval') {
    console.error(
      'Unexpected delivery state',
      JSON.stringify({
        allowFiles: run.spec.allowFiles,
        mode: run.spec.mode,
        jobs: run.jobs.map(({ role, writesFiles, task, summary }) => ({
          role,
          writesFiles,
          task,
          summary,
        })),
        files: run.changes.map((c) => c.path),
        result: run.result,
        issues: run.events.filter((e) => e.kind === 'issue').map((e) => e.text),
      }),
    )
  }
  assert.equal(run.stage, 'approval', run.error)
  if (fromMemory) {
    assert.equal(run.spec.memoryIds.length, 2)
    assert.equal(run.spec.workers, undefined)
    assert.equal(run.spec.assignments, undefined)
    assert.equal(run.spec.consultation, undefined)
    assert.doesNotMatch(run.spec.goal, /Hello OmniTeam/)
    assert.doesNotMatch(JSON.stringify(run), /Internal Welcome|仓库周六/)
  }
  assert.equal(run.events.filter((e) => e.charge).length, run.calls)
  assert.ok(run.events.filter((e) => e.charge).every((e) => e.charge.billing === 'local'))
  assert.equal(existsSync(join(root, 'greeting.txt')), false)
  assert.deepEqual(
    run.changes.map((c) => c.path),
    ['greeting.txt'],
  )
  assert.equal(run.changes[0].content.trim(), 'Hello OmniTeam')
  await waitState(panel, (s) => s.run?.stage === 'approval')
  const panelState = await panel.evaluate(() => window.omni.state())
  assert.equal(panelState.run.changes.length + panelState.history.length + panelState.projects.length, 0)
  await assert.rejects(
    panel.evaluate((id) => window.omni.act('approve', { runId: id, accept: true }), run.id),
    /监视器无此权限/,
  )
  if (await button('查看差异').isVisible()) await button('查看差异').click()
  await button('批准写入').click()
  await button('确认写入').click()
  await waitState(page, (s) => s.run?.delivery?.source === 'approval')
  assert.equal(await readFile(join(root, 'greeting.txt'), 'utf8'), run.changes[0].content)
  console.log('OK native WebView2 host, real Ollama inference, denied monitor approval, exact write')
} finally {
  await app.close()
}
