import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join, resolve } from 'node:path'
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { nativeWindow } from './native-window.mjs'
import { waitState, button } from './window.mjs'

const real = process.argv.includes('--confirm-subscription')
const dir = process.env.OMNI_VERIFY_DIR
if (real && !dir)
  throw Error('Provide OMNI_VERIFY_DIR with a release installation and isolated --test-profile support.')
const text =
  '学校举办阅读活动，学生共 8 组，每组 7 人。一共有多少名学生？只需一人计算，审核后仅交付答案数字，无需文件。'
const fixtureCalls = []
let app, server
try {
  const session = await nativeWindow(undefined, dir, !!dir)
  app = session.app
  const { page, profile } = session
  page.setDefaultTimeout(14000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => button(page, name)
  const click = (name) => btn(name).click()
  const goal = page.getByLabel('任务目标', { exact: true })
  const state = () => page.evaluate(() => window.omni.state())
  const act = (t, v) => page.evaluate(([t, v]) => window.omni.act(t, v), [t, v])
  const initial = await state()
  assert.equal(initial.projects.length, 1)
  assert.equal(initial.projects[0].root, join(profile, 'projects', '我的工作区'))
  assert.equal(initial.history.length, 0)
  assert.equal(initial.profiles.length, 1)
  assert.equal(initial.profiles[0].provider, 'codex')
  assert.equal(initial.keys.length, 0)
  const capture =
    process.argv.includes('--capture') && real ? await mkdtemp(resolve('.cache/quick-tour-')) : undefined
  const frame = async (name) => {
    if (!capture) return
    await page.waitForTimeout(175)
    await page.screenshot({ path: join(capture, name + '.png'), animations: 'disabled', scale: 'css' })
  }
  let model = initial.profiles[0]
  const project = initial.projectId
  const spec = {
    goal: text,
    mode: 'guided',
    selected: [],
    useMemory: true,
    allowFiles: true,
    parallel: 2,
    calls: 5,
    folder: '',
    budget: 0,
  }
  if (real) {
    assert.equal(resolve(initial.projects[0].root), initial.projects[0].root)
    await waitState(page, (s) => s.status[model.id] === 'ChatGPT 已登录', 45000)
    if (capture) {
      console.log('Capture:', capture)
      await page.setViewportSize({ width: 1280, height: 760 })
      await page.evaluate(() => document.fonts.ready)
      await frame('home')
      await click('模型连接')
      await click('添加模型')
      const id = page.getByLabel('模型 ID', { exact: true })
      await id.waitFor()
      await frame('choose')
      await id.fill('DeepSeek')
      await frame('search')
      await page.getByRole('option', { name: 'deepseek-flash', exact: true }).click()
      await frame('price')
      await click('自定义单价')
      const input = page.getByLabel('输入单价', { exact: true })
      await input.fill('')
      let n = 0
      for (const ch of '0.035') {
        await input.pressSequentially(ch)
        await frame('decimal-' + n++)
      }
      assert.equal(await input.inputValue(), '0.035')
      await click('订阅')
      await frame('subscription')
      await click('取消')
      await click('工作台')
      assert.equal((await state()).keys.length, 0)
    }
  } else {
    server = createServer(async (req, res) => {
      if (req.url === '/api/tags')
        return res.end(JSON.stringify({ models: [{ name: 'fixture:local' }] }))
      if (req.url === '/api/show') return res.end(JSON.stringify({ details: { family: 'fixture' } }))
      if (req.url !== '/api/chat') {
        res.writeHead(404)
        res.end()
        return
      }
      let raw = ''
      for await (const chunk of req) raw += chunk
      const prompt = JSON.parse(raw).messages[0].content
      const plan = prompt.includes('Plan the smallest')
      const review = prompt.includes('Independently verify')
      fixtureCalls.push(plan ? 'leader' : review ? 'reviewer' : 'analyst')
      const answer = plan
        ? {
            strategy: 'plan',
            jobs: [{ id: 'a', role: 'analyst', task: 'Calculate the total', deps: [], level: 1 }],
          }
        : review
          ? { approved: true, feedback: 'ok', delivery: '56' }
          : { message: '56', files: [] }
      res.end(
        JSON.stringify({
          message: { content: JSON.stringify(answer) },
          prompt_eval_count: 7,
          eval_count: 3,
        }),
      )
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    await act('remove', model.id)
    const api = {
      ...model,
      id: crypto.randomUUID(),
      provider: 'openai',
      model: 'gpt-4o-mini',
      input: 0.15,
      output: 0.6,
    }
    await act('model', { profile: api, key: 'test-only-invalid-credential' })
    await assert.rejects(act('quickStart', { project, spec, model: api }), /核对/)
    await act('remove', api.id)
    model = {
      ...model,
      provider: 'ollama',
      model: 'fixture:local',
      localPort: server.address().port,
      id: crypto.randomUUID(),
    }
    await act('model', { profile: model })
    model = (await waitState(page, (s) => s.status[model.id] === '本地模型可用')).profiles[0]
    for (const changes of [
      { selected: ['shared.txt'] },
      { mode: 'auto' },
      { budget: 0.001 },
      { independentReview: true },
    ]) {
      await assert.rejects(act('quickStart', { project, spec: { ...spec, ...changes }, model }), /核对/)
    }
    await assert.rejects(
      act('quickStart', { project, spec, model: { ...model, model: 'different' } }),
      /核对/,
    )
    await assert.rejects(act('quickStart', { project: crypto.randomUUID(), spec, model }), /切换/)
    assert.equal(fixtureCalls.length, 0)
    console.log(
      'OK native fast start rejects API, files, auto-write, budget, independent review, stale connection and wrong project',
    )
  }
  await goal.fill(text)
  await frame('goal')
  assert.equal(await page.getByLabel('本轮 API 预算（美元）').count(), 0)
  await click('核对本轮')
  await btn('确认并运行').waitFor()
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await page.keyboard.press('Escape')
  await click('共享文件')
  await page.locator('.task-panel').waitFor()
  assert.equal(await page.locator('dialog[open]').count(), 0)
  assert.ok(await goal.isEditable())
  await page.keyboard.press('Escape')
  await click('模型连接')
  await click('工作台')
  assert.equal(await goal.inputValue(), text)
  await page.keyboard.press('Control+n')
  await click('恢复上一份草稿')
  assert.equal(await goal.inputValue(), text)
  await click('半自主')
  await frame('mode')
  await click('只读')
  await frame('ready')
  assert.equal(await page.locator('.task-panel').count(), 0)
  assert.equal((await state()).history.length, 0)
  assert.match(await btn('启动团队').innerText(), /启动团队/)
  await page.evaluate(() => {
    window.sawReview = false
    new MutationObserver(() => {
      if (document.querySelector('dialog[open],.task-panel')) window.sawReview = true
    }).observe(document.body, { childList: true, subtree: true })
  })
  await click('启动团队')
  await waitState(page, (s) => !!s.run, 18000)
  const stages = new Set()
  let after = await waitState(
    page,
    async (s) => {
      const stage = s.run?.stage
      if (real && stage && !stages.has(stage)) {
        console.log('Observed stage', stage)
        stages.add(stage)
        if (['planning', 'working', 'reviewing'].includes(stage)) await frame(stage)
      }
      return s.run && !s.busy
    },
    real ? 360000 : 30000,
  )
  assert.equal(await page.evaluate(() => window.sawReview), false)
  const run = after.run
  assert.equal(run.stage, 'done', run.error)
  assert.match(run.result, /\b56\b/)
  assert.equal(run.changes.length, 0)
  assert.equal(run.spec.allowFiles, false)
  assert.equal(run.spec.budget, 0)
  assert.equal(run.reserved, 0)
  assert.deepEqual(run.spec.selected, [])
  assert.equal(after.history.length, 1)
  const receipts = run.events.filter((e) => e.charge)
  assert.equal(receipts.length, run.calls)
  assert.ok(receipts.length >= 3)
  assert.ok(
    receipts.every(
      (e) => e.charge.billing === (real ? 'subscription' : 'local') && e.charge.modelId === model.id,
    ),
  )
  assert.ok(run.jobs.length > 0)
  for (const role of ['leader', ...run.jobs.map((j) => j.role), 'reviewer']) {
    assert.ok(
      receipts.some((e) => e.from === role && e.charge.ok),
      'missing ' + role,
    )
  }
  console.log(
    'OK one click, no modal, 56, no API or file changes',
    real ? 'real ChatGPT subscription' : 'local contract fixture',
    receipts.map(({ from, charge: c }) => [from, c.ok, c.input, c.output]),
  )
  await page.locator('.delivery .answer').waitFor()
  await frame('done')
  await click('保存结果')
  await btn('打开结果目录').waitFor()
  const folder = join(profile, 'reports')
  const saved = await readdir(folder)
  assert.equal(saved.length, 1)
  assert.equal(await readFile(join(folder, saved[0]), 'utf8'), run.result)
  assert.deepEqual(await readdir(initial.projects[0].root), [])
  await click('任务列表')
  const list = page.locator('.task-browser')
  await list.locator('.task-open').waitFor()
  await frame('tasks')
  const term = page.getByLabel('搜索任务与交付结果')
  await term.fill('56')
  await list.locator('mark').waitFor()
  await list.locator('.peek').click()
  await list.locator('.preview-copy .answer').waitFor()
  assert.match(await list.locator('.preview-copy').innerText(), /\b56\b/)
  await frame('preview')
  await list.locator('.task-open').click()
  await click('继续协作')
  await page.locator('.reference').waitFor()
  await goal.fill('请给出计算过程，再用一句话说明结果。')
  await frame('follow')
  assert.equal((await state()).history.length, 1)
  assert.equal((await state()).busy, false)
  console.log(
    'OK saved original answer, searched and previewed it, drafted a follow-up without dispatch',
  )
  if (real && process.argv.includes('--receipt')) {
    const summary = {
      version: JSON.parse(await readFile('package.json', 'utf8')).version,
      day: new Date().toISOString().slice(0, 10),
      scenario: 'Isolated native read-only task, eight groups of seven',
      expected: 56,
      verified: true,
      apiCalls: 0,
      changes: 0,
      calls: receipts.map(({ from, charge: c }) => ({
        from,
        billing: c.billing,
        ok: c.ok,
        input: c.input,
        output: c.output,
      })),
    }
    const report = JSON.stringify(summary, null, 2) + '\n'
    await writeFile('.cache/quick-start-receipts.json', report)
    if (capture) await writeFile(join(capture, 'receipt.json'), report)
  }
  if (!real) {
    assert.deepEqual(fixtureCalls, ['leader', 'analyst', 'reviewer'])
    await click('新任务')
    await goal.fill(text)
    await goal.press('Control+Enter')
    after = await waitState(page, (s) => s.history.length === 2 && !s.busy)
    assert.equal(after.run.stage, 'done')
    assert.equal(after.run.spec.mode, 'guided')
    assert.equal(after.run.spec.allowFiles, true)
    assert.equal(fixtureCalls.length, 6)
    await click('新任务')
    await goal.fill(text)
    const proj = (await state()).projects[0]
    await act('memory', {
      project,
      version: proj.memoryVersion ?? 0,
      edit: { action: 'brief', text: 'Test only: student count' },
    })
    await assert.rejects(act('quickStart', { project, spec, model }), /新增共享内容/)
    await click('启动团队')
    await btn('确认并运行').waitFor()
    await page.waitForFunction(() =>
      document.querySelector('.task-panel')?.innerText.includes('及项目记忆'),
    )
    assert.equal(fixtureCalls.length, 6)
    assert.equal((await state()).history.length, 2)
    console.log(
      'OK Ctrl+Enter, draft restoration, guided task, late memory triggers inline review with zero additional calls',
    )
  }
  assert.deepEqual(errors, [])
} finally {
  await app?.close()
  server?.close()
}
