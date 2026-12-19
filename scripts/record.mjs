import { nativeWindow } from './native-window.mjs'
import { mkdir, mkdtemp, copyFile, writeFile, readFile, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
if (!process.argv.includes('--confirm-subscription'))
  throw Error('This recording makes real calls to your Codex subscription')
const dir = await mkdtemp(resolve('.cache/recording-'))
const install = resolve(
  process.env.OMNI_VERIFY_DIR || join(process.env.LOCALAPPDATA, 'Programs', 'OmniTeam'),
)
for (const name of [
  'OmniTeam.exe',
  'runtime/node.exe',
  'worker.cjs',
  'ui/native.js',
  'ui/app.js',
  'ui/app.css',
]) {
  const bytes = await readFile(join(install, name))
  assert.ok(
    bytes.equals(await readFile(join('release/win-x64', name))),
    'Install the matching release before recording',
  )
}
console.log('Recording', dir)
const { app, page, profile } = await nativeWindow(undefined, install, true)
let active = true,
  recording
const button = (name) => page.getByRole('button', { name, exact: true })
const state = () => page.evaluate(() => window.omni.state())
const captures = []
let chapter = 'input'
async function capture(panel) {
  const start = Date.now()
  while (active) {
    const began = Date.now()
    const id = String(captures.length).padStart(4, '0')
    const meta = { chapter, ms: began - start, id }
    await Promise.all([
      page.screenshot({ path: join(dir, 'main' + id + '.png') }),
      panel.screenshot({ path: join(dir, 'panel' + id + '.png'), omitBackground: true }),
    ])
    captures.push(meta)
    await delay(Math.max(25, 450 - (Date.now() - began)))
  }
}
try {
  page.setDefaultTimeout(10000)
  await page.waitForFunction(async () =>
    Object.values((await window.omni.state()).status).includes('ChatGPT 已登录'),
  )
  const initial = await state()
  assert.equal(initial.projects[0].root, join(profile, 'projects', '我的工作区'))
  assert.equal(initial.history.length, 0)
  assert.equal(initial.keys.length, 0)
  assert.equal(initial.profiles.length, 1)
  assert.equal(initial.profiles[0].provider, 'codex')
  await button('我的工作区').click()
  await button('新建项目').click()
  await page.getByPlaceholder('例如 社区图书馆').fill('社区图书馆')
  await button('创建项目').click()
  await button('社区图书馆').waitFor()
  const panelPromise = app.waitForEvent('window')
  await button('悬浮挂件').click()
  const panel = await panelPromise
  const media = join(dir, 'media')
  await mkdir(media, { recursive: true })
  await page.screenshot({ path: join(media, 'workspace.png') })
  recording = capture(panel)
  await delay(1700)
  await page.locator('.example').first().click()
  await delay(1800)
  chapter = 'scope'
  await button('启动团队').click()
  await delay(2400)
  await button('确认并运行').click()
  chapter = 'plan'
  let last = '',
    saved = false
  for (let i = 0; i < 450; i++) {
    const r = (await state()).run
    if (r) {
      if (last !== r.stage) {
        last = r.stage
        console.log(last, r.calls, r.error || '')
      }
      if (['failed', 'stopped'].includes(last)) throw Error(r.error || 'stopped')
      if (last === 'working') {
        chapter = 'parallel'
        if (!saved && r.jobs.length >= 2 && r.jobs.every((j) => j.model)) {
          await delay(300)
          await page.screenshot({ path: join(media, 'team.png') })
          await panel.screenshot({ path: join(media, 'monitor.png'), omitBackground: true })
          saved = true
          await button('任务分工').click()
          await page.waitForSelector('.job')
          await page.screenshot({ path: join(media, 'plan.png') })
        }
      }
      if (last === 'reviewing' || last === 'negotiating' || last === 'revising') {
        if (chapter !== 'review') await button('交接记录').click()
        chapter = 'review'
        await page.locator('.runbody').evaluate((el) => el.scrollTo(0, el.scrollHeight))
      }
      if (last === 'approval') break
    }
    await delay(500)
  }
  assert.equal(last, 'approval')
  assert.ok(saved, 'No observed parallel assignments')
  const before = await state()
  assert.deepEqual(await readdir(before.projects[0].root), [], 'No changes before approval')
  assert.deepEqual(before.run.changes.map((c) => c.path).sort(), ['hours.txt', 'welcome.md'])
  assert.deepEqual(before.run.jobs.map((j) => j.role).sort(), ['analyst', 'designer'])
  assert.ok(before.run.jobs.every((j) => !j.deps.length && j.state === 'done'))
  const receipts = before.run.events.filter((e) => e.charge)
  assert.ok(receipts.every((e) => e.charge.billing === 'subscription'))
  for (const id of ['leader', 'designer', 'analyst', 'reviewer'])
    assert.ok(receipts.some((e) => e.from === id && e.charge.ok))
  const calls = receipts.filter((e) => e.job && e.charge.ok)
  assert.equal(calls.length, 2)
  const start = Math.max(
    ...calls.map((e) => before.run.events.find((a) => a.route?.sequence === e.charge.sequence).at),
  )
  const end = Math.min(...calls.map((e) => e.at))
  assert.ok(end > start, 'Calls did not overlap')
  chapter = 'diff'
  await page.waitForSelector('.delta')
  await page.screenshot({ path: join(media, 'approval.png') })
  await delay(2600)
  await button('批准写入').click()
  await delay(1500)
  await button('确认写入').click()
  await page.locator('.pill.done').waitFor()
  chapter = 'delivery'
  const done = await state()
  const r = done.run
  assert.ok(r.changes.length === 2 && r.jobs.length === 2)
  for (const c of r.changes)
    assert.equal(await readFile(join(done.projects[0].root, c.path), 'utf8'), c.content)
  const evidence = {
    host: 'OmniTeam.exe',
    worker: 'bundled',
    authentication: 'ChatGPT via official Codex CLI',
    parallelOverlapMs: end - start,
    checks: { emptyBeforeApproval: true, approvedFilesMatch: true },
    calls: r.calls,
    stages: r.events
      .filter((e) => e.kind === 'route' || e.kind === 'usage')
      .map(({ at, from, to, charge, route }) => ({
        sequence: route?.sequence ?? charge?.sequence,
        billing: charge?.billing,
        ok: charge?.ok,
        at,
        from,
        to,
        input: charge?.input,
        output: charge?.output,
      })),
    files: r.changes.map((c) => c.path),
    approved: r.stage === 'done',
    commit: r.commit,
  }
  await writeFile(join(dir, 'proof.json'), JSON.stringify(evidence, null, 2))
  await writeFile(join(media, 'codex-receipts.json'), JSON.stringify(evidence, null, 2) + '\n')
  console.log('OK', r.calls, 'subscription calls, overlap (ms)', end - start, 'and approved files match')
  await delay(2400)
  await button('用量').click()
  chapter = 'usage'
  await delay(3200)
  await page.screenshot({ path: join(media, 'usage.png') })
  for (const file of await readdir(media)) await copyFile(join(media, file), resolve('docs/media', file))
  console.log('OK', captures.length)
} finally {
  active = false
  if (recording) await recording
  await writeFile(join(dir, 'frames.json'), JSON.stringify(captures))
  await app.close()
}
