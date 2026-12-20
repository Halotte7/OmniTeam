// Windows two-phase verification with the real clock, native debug host and
// production worker. Only opens a dedicated, randomly named test profile.
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'
import { nativeWindow } from './native-window.mjs'
import { waitState } from './window.mjs'

const args = process.argv.slice(2)
const prepare = args.includes('--prepare')
const inspect = args.includes('--inspect')
const resume = args.includes('--resume')
assert.equal(
  [prepare, inspect, resume].filter(Boolean).length,
  1,
  'Choose --prepare, --inspect or --resume',
)
if (!inspect && !args.includes('--confirm-subscription'))
  throw Error('Real requests consume Codex subscription allowance. Pass --confirm-subscription.')
assert.ok(!process.env.OMNI_NODE_HOST, 'A native Windows host is required')
const key = prepare ? randomBytes(12).toString('hex') : args.find((a) => a.startsWith('--id='))?.slice(5)
assert.match(key ?? '', /^[a-f0-9]{24}$/, 'Pass --id=... from --prepare')
const cache = resolve('.cache')
const out = join(cache, 'overnight-' + key)
const profile = join(tmpdir(), 'OmniTeam-overnight-' + key)
const installation = resolve(process.env.OMNI_VERIFY_DIR || 'release/debug')
const digest = async (file) =>
  createHash('sha256')
    .update(await readFile(file))
    .digest('hex')
const hash = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex')
const day = (t) => {
  const d = new Date(t)
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000
}
const stamp = (t) => new Date(t).toISOString()
const files = ['OmniTeam.exe', 'worker.cjs', 'ui/app.js', 'ui/app.css']
const signature = async (dir) =>
  Object.fromEntries(await Promise.all(files.map(async (f) => [f, await digest(join(dir, f))])))
const build = await signature(installation)
const priorPath = args.find((arg) => arg.startsWith('--upgrade-from='))?.slice('--upgrade-from='.length)
if (priorPath) assert.ok(!prepare, 'An upgrade can only inspect or resume an existing checkpoint')
const stateFile = join(out, 'private.json')
const note = '自习室东区开放 28 席，西区开放 14 席。'
const goal =
  '校对社区图书馆阅览区的开放总席位数。大厅旧牌上写着 50 席，但包含已封闭的地下区。按项目记录只计算目前开放的两个区域，遇到分歧可自行找同事核实。只交付 seats.txt，内容仅为两位阿拉伯数字。'
const readState = async () => JSON.parse(await readFile(stateFile, 'utf8'))
const before = prepare ? undefined : await readState()
if (prepare) {
  assert.equal(
    build['OmniTeam.exe'],
    await digest(resolve('release/debug/OmniTeam.exe')),
    'Prepare using the debug build or its exact copy',
  )
  await mkdir(cache, { recursive: true })
  await mkdir(out)
  await mkdir(profile)
} else {
  if (priorPath) {
    // Bind the source to the actual parked build and verify the destination
    // against both native packages. Neither the task nor its consent is edited.
    assert.deepEqual(before.build, await signature(resolve(priorPath)), 'Unexpected source build')
    assert.deepEqual(build, await signature(resolve('release/debug')), 'Use an exact debug host copy')
    const release = await signature(resolve('release/win-x64'))
    for (const f of files.slice(1)) assert.equal(build[f], release[f], f)
    assert.notEqual(before.build['worker.cjs'], build['worker.cjs'], 'Expected a different build')
  } else assert.deepEqual(before.build, build, 'Use the same isolated build for both visits')
  if (resume) assert.ok(day(Date.now()) > day(before.at), 'Wait until a later local calendar day')
}
assert.equal(await realpath(profile), profile)
assert.equal(await realpath(out), out)
console.log('Overnight verification --id=' + key)
const { app, page } = await nativeWindow(profile, installation, false)
const state = () => page.evaluate(() => window.omni.state())
const act = (op, data) => page.evaluate(([op, data]) => window.omni.act(op, data), [op, data])
const button = (name) => page.getByRole('button', { name, exact: true })
const dialog = page.getByRole('dialog')
const picture = async (name) =>
  page.screenshot({ path: join(out, name + '.png'), scale: 'css', animations: 'disabled' })
const receipts = (r) =>
  r.events.flatMap((e) => (e.charge ? [e.charge] : [])).sort((a, b) => a.sequence - b.sequence)
const root = join(profile, 'projects', '我的工作区')
const approvalOrError = (s) => s.run && !s.busy
try {
  page.setDefaultTimeout(25000)
  await page.setViewportSize({ width: 1320, height: 860 })
  const s = await waitState(page, (s) => s.status[s.profiles[0].id], 45000)
  assert.equal(s.profiles.length, 1)
  assert.equal(s.keys.length, 0)
  assert.equal(s.status[s.profiles[0].id], 'ChatGPT 已登录')
  assert.ok(s.projects.some((p) => p.root === root))
  if (prepare) {
    assert.equal(s.history.length, 0)
    assert.equal(s.projects.length, 1)
    const add = async (version, kind, text, manual = false) =>
      act('memory', { project: s.projectId, version, edit: { action: 'create', kind, text, manual } })
    await add(0, 'term', '阅览区 = 自习室')
    await add(1, 'fact', note)
    await add(2, 'rule', '已封闭的区域不计入可用席位。')
    await add(3, 'fact', '车库通道维护至周末。')
    await add(4, 'fact', '阅览区历史接待人数仅供内审。', true)
    await page.getByLabel('任务目标').fill(goal)
    await button('启动团队').click()
    await dialog.locator('.shared-content summary').click()
    const consent = await dialog.innerText()
    assert.match(consent, /东区开放 28 席/)
    assert.doesNotMatch(consent, /历史接待|车库通道/)
    assert.match(consent, /不使用付费 API/)
    await picture('scope')
    await button('确认并运行').click()
    const active = await waitState(
      page,
      (s) => s.run?.events.some((e) => e.route?.activity === 'work') || approvalOrError(s),
      300000,
    )
    assert.equal(active.run.stage, 'working', active.run.error)
    await button('暂存任务').click()
    const { run: r } = await waitState(page, approvalOrError, 300000)
    assert.equal(r.stage, 'shelved', r.error)
    assert.equal(r.spec.memoryIds.length, 3)
    assert.equal(r.spec.smartMemory, true)
    assert.equal(r.spec.budget, 0)
    assert.equal(r.spec.workers, undefined)
    assert.equal(r.spec.assignments, undefined)
    assert.equal(r.reserved, 0)
    assert.equal(r.timing.running, false)
    assert.ok(r.recovery.saved >= 2)
    assert.equal(receipts(r).length, r.calls)
    assert.equal(r.recovery.saved, receipts(r).filter((c) => c.ok).length)
    assert.deepEqual(await readdir(root), [])
    await button('从断点继续').waitFor()
    await picture('shelved')
    await add(5, 'fact', '阅览区下月翻修后计划新增 20 席。')
    await act('new', '次日工作区')
    const data = {
      build,
      id: r.id,
      projectId: r.projectId,
      calls: r.calls,
      saved: r.recovery.saved,
      at: r.recovery.at,
      elapsed: r.timing.elapsed,
      receipts: hash(receipts(r)),
      events: hash(r.events),
      scope: hash(r.spec),
    }
    await writeFile(stateFile, JSON.stringify(data), { flag: 'wx' })
    console.log(
      'Saved at',
      stamp(data.at),
      data.calls,
      'calls',
      data.saved,
      'reusable responses',
      r.recovery.next,
    )
  } else {
    assert.notEqual(s.projectId, before.projectId)
    assert.equal(s.backlog, 1)
    assert.ok(!s.busy)
    assert.doesNotMatch(JSON.stringify(s), /历史接待|自习室东区/)
    await button('待继续与待批准').click()
    const item = page.locator('.backlog .taskresult')
    await item.waitFor()
    const days = day(Date.now()) - day(before.at)
    const label = await item.locator('time').innerText()
    if (days < 2) assert.ok(label.includes(days ? '昨天' : '今天'))
    await picture(inspect ? 'reopened' : 'inbox')
    await item.click()
    const { run: r } = await waitState(page, (s) => s.run?.id === before.id)
    assert.equal(r.stage, 'shelved')
    assert.equal(r.recovery.saved, before.saved)
    assert.equal(hash(r.spec), before.scope)
    assert.equal(hash(r.events), before.events)
    assert.equal(r.timing.elapsed, before.elapsed)
    assert.equal(r.timing.running, false)
    assert.equal(r.calls, before.calls)
    assert.equal(hash(receipts(r)), before.receipts)
    await button('从断点继续').click()
    await dialog.locator('.shared-content summary').click()
    const preview = await dialog.innerText()
    assert.match(preview, /东区开放 28 席/)
    assert.doesNotMatch(preview, /历史接待|车库通道|下月翻修|新增 20/)
    await picture(inspect ? 'preview' : 'resume')
    assert.equal((await state()).run.calls, before.calls)
    assert.deepEqual(await readdir(root), [])
    if (inspect) {
      console.log('Verified without starting a request', label, r.calls, 'calls')
      await act('switch', s.projectId)
    } else {
      const at = Date.now()
      await button('确认续跑').click()
      await waitState(page, (s) => s.run?.restarts === 1, 30000)
      const { run: done } = await waitState(page, approvalOrError, 1200000)
      await picture('approval')
      assert.equal(done.id, r.id)
      assert.equal(done.stage, 'approval', done.error)
      assert.equal(done.restarts, 1)
      assert.equal(done.reserved, 0)
      assert.equal(hash(done.spec), before.scope)
      const all = receipts(done)
      assert.equal(all.length, done.calls)
      assert.equal(hash(all.slice(0, r.calls)), before.receipts)
      assert.ok(all.every((c, i) => c.sequence === i + 1 && c.billing === 'subscription'))
      const dispatch = done.events.filter((e) => e.route)
      assert.equal(dispatch.length, done.calls)
      assert.ok(dispatch.slice(r.calls).every((e) => e.at >= at && e.route.activity !== 'plan'))
      const work = dispatch.filter((e) => e.route.activity === 'work' && all[e.route.sequence - 1].ok)
      assert.equal(new Set(work.map((e) => e.job)).size, work.length)
      assert.equal(work.length, done.jobs.length)
      const messages = done.events.filter((e) => e.exchange)
      const links = messages.map((e) => [e.job, e.exchange, e.sourceCall].join('/'))
      assert.equal(new Set(links).size, links.length)
      const after = Date.now()
      assert.ok(done.timing.elapsed >= r.timing.elapsed)
      assert.ok(done.timing.elapsed - r.timing.elapsed <= after - at + 1000)
      assert.equal(done.timing.running, false)
      assert.equal(done.changes.length, 1)
      assert.equal(done.changes[0].path, 'seats.txt')
      assert.equal(done.changes[0].content.trim(), '42')
      assert.deepEqual(await readdir(root), [])
      await act('approve', { runId: r.id, accept: true })
      const path = join(root, 'seats.txt')
      const final = await state()
      assert.equal(final.run.delivery.source, 'approval')
      assert.equal(final.backlog, 0)
      assert.equal(await readFile(path, 'utf8'), done.changes[0].content)
      await picture('delivery')
      const proof = {
        startedWorkerSHA256: before.build['worker.cjs'],
        startedUiSHA256: before.build['ui/app.js'],
        upgradedBeforeResume: !!priorPath,
        workerSHA256: build['worker.cjs'],
        uiSHA256: build['ui/app.js'],
        platform: 'Windows desktop · isolated debug host · Codex CLI',
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        savedAt: stamp(before.at),
        confirmedAt: stamp(at),
        approvedAt: stamp(final.run.delivery.at),
        localCalendarDays: days,
        offlineMs: at - before.at,
        lastActiveMs: before.elapsed,
        totalActiveMs: done.timing.elapsed,
        reused: before.saved,
        initialCalls: before.calls,
        newCalls: done.calls - before.calls,
        inputsUnchanged: true,
        noReplay: true,
        output: 'seats.txt',
        value: 42,
        outputSHA256: await digest(path),
        calls: dispatch.map(({ route, to, job, at }, i) => ({
          sequence: route.sequence,
          role: to,
          job,
          activity: route.activity,
          at: stamp(at),
          ok: all[i].ok,
          ms: all[i].ms,
          inputTokens: all[i].input,
          outputTokens: all[i].output,
          billing: all[i].billing,
        })),
      }
      await writeFile(join(out, 'overnight-receipts.json'), JSON.stringify(proof, null, 2) + '\n', {
        flag: 'wx',
      })
      console.log('Verified midnight resume and separate approval', JSON.stringify(proof))
    }
  }
} finally {
  await app.close()
}
