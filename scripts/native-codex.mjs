import { waitState } from './window.mjs'
import { nativeWindow } from './native-window.mjs'
import { join, resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

if (!process.argv.includes('--confirm-subscription'))
  throw Error(
    'Pass --confirm-subscription to perform real ChatGPT subscription calls. No API keys or project content are used.',
  )
if (process.platform !== 'win32') throw Error('Requires the Windows native host')
const dir = resolve(
  process.env.OMNI_VERIFY_DIR || join(process.env.LOCALAPPDATA, 'Programs', 'OmniTeam'),
)
const hash = async (file) =>
  createHash('sha256')
    .update(await readFile(file))
    .digest('hex')
if (process.argv.includes('--release')) {
  for (const file of [
    'OmniTeam.exe',
    'runtime/node.exe',
    'worker.cjs',
    'ui/app.js',
    'ui/app.css',
    'ui/native.js',
    'ui/index.html',
  ]) {
    assert.equal(
      await hash(join(dir, file)),
      await hash(join('release', 'win-x64', file)),
      file + ' must match release',
    )
  }
  console.log('OK installed application matches the release build')
}
const { app, page, profile } = await nativeWindow(undefined, dir, true)
const button = (name) => page.getByRole('button', { name, exact: true })
const state = () => page.evaluate(() => window.omni.state())
const act = (op, value) => page.evaluate(([op, value]) => window.omni.act(op, value), [op, value])
const waitForIdle = async (key) => {
  for (let n = 0; n < 520; n++) {
    const s = await state()
    const id = s.profiles[0].id
    const problem = await page.locator('.toast').allTextContents()
    if (problem.length) throw Error(problem.join(' '))
    if (
      !s.connecting &&
      !s.status[id]?.includes('正在') &&
      (s[key]?.[id] || s.limitsIssue?.[id] || s.codexTests?.[id]?.issue)
    )
      return s
    await delay(200)
  }
  throw Error('Deadline exceeded: ' + key)
}
try {
  page.setDefaultTimeout(15000)
  await waitState(page, (s) => Object.keys(s.status).length > 0)
  const s = await state()
  assert.equal(s.projects[0].root, join(profile, 'projects', '我的工作区'), 'requires a fresh profile')
  assert.equal(s.profiles.length, 1)
  assert.equal(s.keys.length, 0)
  assert.equal(s.history.length, 0)
  const c = s.profiles[0]
  assert.equal(c.provider, 'codex')
  assert.equal(s.status[c.id], 'ChatGPT 已登录')
  console.log('OK native EXE and bundled worker, ChatGPT login, empty test project')
  await button('模型连接').click()
  if (process.argv.includes('--quota')) {
    await button('查询额度').click()
    const after = await waitForIdle('codexLimits')
    assert.ok(
      after.codexLimits?.[c.id]?.windows?.length,
      after.limitsIssue?.[c.id] ||
        (await page.locator('body').evaluate((el) => el.querySelector('.toast')?.innerText)) ||
        'No official windows',
    )
    await page.locator('.quotaitem').first().waitFor()
    assert.equal(after.history.length, 0)
    console.log('OK official Codex rate limits reached the UI; no quota values recorded')
  }
  if (process.argv.includes('--probe')) {
    await button('试运行').click()
    await button('发送一次验证').click()
    const after = await waitForIdle('codexTests')
    assert.equal(after.codexTests?.[c.id]?.ok, true, after.codexTests?.[c.id]?.issue)
    assert.equal(after.history.length, 0)
    await page.locator('.checknote.ok').waitFor()
    console.log('OK real opt-in verification; no task or project data sent')
  }
  if (!process.argv.includes('--probe-only')) {
    await button('工作台').click()
    const spec = {
      goal: 'Assign exactly one task to Analyst. Calculate 19 + 23. Deliver the number 42 and no files.',
      calls: 4,
      parallel: 1,
      mode: 'guided',
      selected: [],
      allowFiles: false,
      useMemory: false,
      folder: '',
      budget: 0,
    }
    const preview = await act('previewShared', { spec, project: s.projectId })
    assert.equal(preview.files.length, 0)
    assert.equal(preview.memory, '')
    await act('start', {
      spec,
      models: [c.id],
      project: s.projectId,
      consent: false,
      sharedDigest: preview.digest,
    })
    let stage
    for (let i = 0; i < 720; i++) {
      const x = await state()
      if (x.run?.stage !== stage) {
        stage = x.run?.stage
        console.log('stage', stage)
      }
      if (!x.busy) {
        const r = x.run
        assert.equal(r.stage, 'done', r.error)
        assert.match(r.result, /42/)
        const receipts = r.events.filter((e) => e.charge)
        assert.equal(receipts.length, r.calls)
        assert.ok(receipts.length >= 3)
        assert.ok(
          receipts.every((e) => e.charge.billing === 'subscription' && e.charge.modelId === c.id),
        )
        for (const role of ['leader', 'analyst', 'reviewer'])
          assert.ok(receipts.some((e) => e.from === role && e.charge.ok))
        assert.equal(r.changes.length, 0)
        assert.equal(r.reserved, 0)
        if (process.argv.includes('--quota')) {
          const panelPromise = app.waitForEvent('window')
          await button('悬浮挂件').click()
          const panel = await panelPromise
          await panel.locator('.monitor-foot [title*="快照"]').waitFor()
          assert.equal((await panel.evaluate(() => window.omni.state())).profiles.length, 0)
          console.log('OK monitor shows the selected subscription snapshot')
        }
        console.log('OK genuine team result, subscription receipts', r.calls, 'and zero API calls')
        break
      }
      await delay(500)
    }
    assert.equal(stage, 'done')
  }
} finally {
  await app.close()
}
