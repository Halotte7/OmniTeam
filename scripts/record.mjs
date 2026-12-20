import { waitState } from './window.mjs'
import { nativeWindow } from './native-window.mjs'
import { mkdir, mkdtemp, copyFile, writeFile, readFile, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
if (!process.argv.includes('--confirm-subscription'))
  throw Error('This recording makes real calls to your Codex subscription')
const localModel = process.argv.find((a) => a.startsWith('--local='))?.slice(8)
const port = Number(process.env.OMNI_OLLAMA_PORT || 11434)
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535)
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
  page.setDefaultTimeout(25000)
  await page.setViewportSize({ width: 1320, height: 860 })
  await waitState(page, (s) => Object.values(s.status).includes('ChatGPT 已登录'))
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
  panel.setDefaultTimeout(20000)
  const dialog = page.getByRole('dialog')
  let local
  if (localModel) {
    await button('模型连接').click()
    await button('添加模型').click()
    await dialog.locator('select').first().selectOption('ollama')
    await dialog.getByLabel('Ollama 本机端口').fill(String(port))
    await button('读取本地模型').click()
    await page.waitForFunction(
      (name) => [...document.querySelectorAll('#local option')].some((x) => x.value === name),
      localModel,
    )
    await dialog.locator('input[list=local]').fill(localModel)
    await button('保存连接').click()
    await page.getByText('本地模型可用', { exact: true }).waitFor()
    local = (await state()).profiles.find((p) => p.provider === 'ollama')
    assert.equal(local.model, localModel)
    assert.equal(local.localPort ?? 11434, port)
    await button('工作台').click()
  }
  const media = join(dir, 'media')
  await mkdir(media, { recursive: true })
  await page.screenshot({ path: join(media, 'workspace.png') })
  recording = capture(panel)
  await delay(1700)
  chapter = 'memory'
  await button('项目记忆').click()
  await button('新增记忆').click()
  await dialog.getByLabel('记忆类别').selectOption('rule')
  await dialog.getByLabel('记忆内容').fill('读者公告统一使用中文，时间使用 24 小时制。')
  await button('保存条目').click()
  await page.locator('.note-entry').waitFor()
  await page.screenshot({ path: join(media, 'memory.png') })
  await delay(1750)
  await button('工作台').click()
  chapter = 'example'
  await page.locator('.example').first().click()
  await button('记忆 1 / 1').waitFor()
  if (local) {
    await button('运行限制').click()
    await dialog.getByLabel('调用上限（含重试）').fill('8')
    await button('完成').click()
    await button('调整本轮团队').click()
    await button('指定范围').click()
    for (const item of await dialog.locator('.rolechoices label').all()) {
      const check = item.locator('input')
      if (!(await check.isDisabled()))
        await check.setChecked(/Analyst|Designer/.test(await item.innerText()))
    }
    await dialog.getByLabel('指定一次成员问答').check()
    await dialog.getByLabel('提问人').selectOption('designer')
    assert.equal(await dialog.getByLabel('答复人').inputValue(), 'analyst')
    await dialog.locator('.model-assignments summary').click()
    for (const role of ['Team Leader', 'Analyst', 'Designer', 'Reviewer'])
      await dialog
        .getByLabel(role + ' 本轮模型')
        .selectOption(role === 'Analyst' ? local.id : initial.profiles[0].id)
    await dialog.locator('.team-config').evaluate((e) => (e.scrollTop = 0))
    await page.screenshot({ path: join(media, 'consultation.png') })
    await delay(1800)
    await button('确定 · 2').click()
  }
  await delay(1800)
  chapter = 'scope'
  await button('启动团队').click()
  await delay(2400)
  assert.match(await dialog.innerText(), /不使用付费 API/)
  assert.equal(await dialog.locator('.modelline input:checked').count(), local ? 2 : 1)
  await button('确认并运行').click()
  chapter = 'plan'
  let last = '',
    saved = false
  let asked = false
  let renewed = false
  let resumeEvidence = []
  for (let i = 0; i < 720; i++) {
    const r = (await state()).run
    if (r) {
      if (last !== r.stage) {
        last = r.stage
        console.log(last, r.calls, r.error || '')
      }
      if (
        last === 'failed' &&
        local &&
        !renewed &&
        r.calls === 8 &&
        r.recovery?.extendBy >= 4 &&
        process.argv.includes('--allow-4-more')
      ) {
        assert.equal(r.spec.budget, 0)
        assert.deepEqual(await readdir((await state()).projects[0].root), [])
        resumeEvidence = r.events.filter((e) => e.exchange)
        chapter = 'renewal'
        await button('追加授权').click()
        await dialog.getByLabel('追加调用次数').selectOption('4')
        await dialog.locator('.review-saved').waitFor()
        await page.screenshot({ path: join(media, 'renewal.png') })
        await delay(1800)
        await button('批准追加 4 次并续跑').click()
        await waitState(page, (s) => s.run.id === r.id && s.run.restarts === 1, 45000)
        renewed = true
        chapter = 'resumed'
        continue
      }
      if (['failed', 'stopped'].includes(last)) {
        await writeFile(
          join(dir, 'stopped-reason.json'),
          JSON.stringify(
            { reason: r.error, events: r.events.filter((e) => e.exchange || e.kind === 'issue') },
            null,
            2,
          ),
        )
        throw Error(r.error || 'stopped')
      }
      if (last === 'working') {
        if (!asked) chapter = 'parallel'
        if (!saved && r.jobs.length >= 2 && r.jobs.every((j) => j.model)) {
          await delay(300)
          await page.screenshot({ path: join(media, 'team.png') })
          await panel.screenshot({ path: join(media, 'monitor.png'), omitBackground: true })
          saved = true
          await button('任务分工').click()
          await page.waitForSelector('.job')
          await page.screenshot({ path: join(media, 'plan.png') })
          await panel.getByRole('button', { name: /消息 \d+/ }).click()
        }
      }
      if (
        local &&
        saved &&
        !asked &&
        r.events.some((e) => e.exchange === 'answer' && e.from === 'analyst' && e.to === 'designer')
      ) {
        asked = true
        chapter = 'dialogue'
        await button('交接记录').click()
        const answer = panel.locator('.panel-entry').filter({ hasText: '答复' }).first()
        if (await answer.count()) await answer.getByRole('button').click()
        await delay(380)
        await page.screenshot({ path: join(media, 'consultation-exchange.png') })
        await panel.screenshot({ path: join(media, 'monitor-exchange.png'), omitBackground: true })
      }
      if (last === 'reviewing' || last === 'negotiating' || last === 'revising') {
        if (!['review', 'resumed'].includes(chapter)) await button('交接记录').click()
        chapter = renewed ? 'resumed' : 'review'
        await page.locator('.runbody').evaluate((el) => el.scrollTo(0, el.scrollHeight))
      }
      if (last === 'approval') break
    }
    await delay(500)
  }
  assert.equal(last, 'approval')
  assert.ok(saved, 'No observed parallel assignments')
  if (local) assert.ok(asked, 'No observed dialogue')
  const before = await state()
  assert.deepEqual(await readdir(before.projects[0].root), [], 'No changes before approval')
  assert.deepEqual(before.run.changes.map((c) => c.path).sort(), ['hours.txt', 'welcome.md'])
  assert.deepEqual(before.run.jobs.map((j) => j.role).sort(), ['analyst', 'designer'])
  assert.ok(before.run.jobs.every((j) => !j.deps.length && j.state === 'done'))
  if (renewed) {
    assert.equal(before.run.additionalCalls, 4)
    assert.equal(before.run.restarts, 1)
    assert.equal(before.run.spec.calls, 8)
    assert.ok(before.run.calls <= 12)
    const messages = before.run.events.filter((e) => e.exchange)
    assert.deepEqual(messages.slice(0, resumeEvidence.length), resumeEvidence)
    assert.deepEqual(
      messages.filter((e) => e.sourceCall <= 8),
      resumeEvidence,
    )
  }
  const receipts = before.run.events.filter((e) => e.charge)
  assert.ok(
    receipts.every(
      (e) => e.charge.billing === (local && e.from === 'analyst' ? 'local' : 'subscription'),
    ),
  )
  assert.ok(
    receipts.every(
      (e) => e.charge.modelId === (local && e.from === 'analyst' ? local.id : initial.profiles[0].id),
    ),
  )
  assert.equal(before.run.spec.budget, 0)
  assert.ok(
    before.run.events.filter((e) => e.kind === 'message').every((e) => e.sourceCall && e.exchange),
  )
  if (local) {
    assert.ok(
      before.run.events.some(
        (e) => e.exchange === 'question' && e.from === 'designer' && e.to === 'analyst',
      ),
    )
    const pair = before.run.events.filter(
      (e) => e.route && ['consult', 'answer', 'clarify'].includes(e.route.activity),
    )
    assert.deepEqual(
      pair.map((e) => e.route.activity),
      ['consult', 'answer', 'clarify'],
    )
    assert.deepEqual(
      pair.map((e) => e.route.billing),
      ['subscription', 'local', 'subscription'],
    )
    assert.ok(pair.every((e) => e.job === pair[0].job))
    assert.deepEqual(before.run.spec.consultation, { from: 'designer', to: 'analyst' })
  }
  for (const id of ['leader', 'designer', 'analyst', 'reviewer'])
    assert.ok(receipts.some((e) => e.from === id && e.charge.ok))
  const calls = receipts.filter(
    (e) =>
      e.job &&
      e.charge.ok &&
      ['work', 'consult'].includes(
        before.run.events.find((a) => a.route?.sequence === e.charge.sequence)?.route.activity,
      ),
  )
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
    localModel,
    subscription: receipts.filter((e) => e.charge.billing === 'subscription').length,
    local: receipts.filter((e) => e.charge.billing === 'local').length,
    paidAPI: receipts.filter((e) => e.charge.billing === 'api').length,
    limit: r.spec.calls,
    additionalCalls: r.additionalCalls ?? 0,
    restarts: r.restarts ?? 0,
    handoffs: r.events
      .filter((e) => e.exchange)
      .map(({ from, to, exchange, sourceCall }) => ({ from, to, exchange, sourceCall })),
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
  console.log(
    'OK',
    evidence.subscription,
    'subscription and',
    evidence.local,
    'local calls, overlap (ms)',
    end - start,
    'and approved files match',
  )
  await writeFile(
    join(dir, 'review-local-only.json'),
    JSON.stringify({ dialogue: r.events.filter((e) => e.exchange), proposals: r.changes }, null, 2),
  )
  await delay(2400)
  if (local) {
    chapter = 'trace'
    const q = r.events.find((e) => e.exchange === 'answer' && e.from === 'analyst')
    const entry = panel.locator('.panel-entry').filter({ hasText: '答复' }).first()
    await entry.getByRole('button').click()
    await page.locator('.event.focused').waitFor()
    assert.equal((await page.locator('.event.focused p').textContent()).trim(), q.text.trim())
    await delay(1650)
    await page.locator('.event.focused .event-model').click()
    await page.locator('.callitem.targeted[open]').waitFor()
    await delay(1900)
    await button('回到这条消息').click()
    await delay(700)
    await panel.getByRole('button', { name: /成员 \d+/ }).click()
  }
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
