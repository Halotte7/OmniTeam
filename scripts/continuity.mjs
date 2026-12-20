// Disposable Windows UI exercise. A deterministic loopback fixture lets us
// park precisely inside a second-level question, without paid requests.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, readFile, readdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { nativeWindow } from './native-window.mjs'
import { waitState } from './window.mjs'

const dir = process.env.OMNI_VERIFY_DIR
let native = await nativeWindow(undefined, dir, !!dir)
const shots = resolve('.cache', 'continuity')
await mkdir(shots, { recursive: true })
const page = () => native.page
const button = (name) => page().getByRole('button', { name, exact: true })
const state = () => page().evaluate(() => window.omni.state())
const api = (op, data) => page().evaluate(([op, data]) => window.omni.act(op, data), [op, data])
const shot = async (name) => {
  await page().evaluate(() => document.fonts.ready)
  await page().screenshot({ path: join(shots, name + '.png'), scale: 'css' })
}
const release = Promise.withResolvers()
const arrived = Promise.withResolvers()
const trace = []
const goal = '整理 PV 发电量的单位与显示精度。'
const rows = [
  [
    'leader',
    {
      strategy: '先核实计量口径，再整理报表。',
      jobs: [
        { id: 'a', role: 'developer', task: '核对原始读数并整理报表', level: 2 },
        { id: 'b', role: 'designer', task: '核对展示文案', deps: ['a'], level: 1 },
      ],
    },
  ],
  ['developer', { message: '源表没有单位', ask: { to: 'analyst', question: '电表的换算系数是多少？' } }],
  [
    'analyst',
    { message: '需要原始依据', ask: { to: 'researcher', question: '原始读数是多少，单位是什么？' } },
  ],
  ['researcher', { message: '原始读数 750 Wh。' }],
  ['analyst', { message: '换算系数是 0.001。共 0.75 kWh。' }],
  ['developer', { message: '展示精度未规定', ask: { to: 'designer', question: '报表需要几位小数？' } }],
  ['designer', { message: '请保留两位。' }],
  [
    'developer',
    { message: '整理完成，读数为 0.75 kWh。', files: [{ path: 'meter.txt', content: '0.75 kWh' }] },
  ],
  ['designer', { message: '单位和小数位已核对。' }],
  ['reviewer', { approved: true, feedback: '已复核读数、单位与文件。', delivery: '核对通过。' }],
]
const server = createServer(async (req, res) => {
  if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'fixture' }] }))
  if (req.url === '/api/show') return res.end(JSON.stringify({ details: { family: 'local' } }))
  if (req.url !== '/api/chat') return res.writeHead(404).end()
  let text = ''
  req.setEncoding('utf8')
  for await (const piece of req) text += piece
  const prompt = JSON.parse(text).messages.at(-1).content
  const i = trace.length
  const role = prompt.match(/^You are .+?\((\w+)\)/)[1]
  assert.equal(role, rows[i][0])
  assert.match(prompt, /南区光伏电站/)
  assert.match(prompt, /PV = 光伏/)
  assert.doesNotMatch(prompt, /不共享|无关|隔日新增/)
  trace.push(role)
  if (i === 2) {
    arrived.resolve()
    await release.promise
  }
  if (i === 3) assert.match(prompt, /原始读数是多少/)
  if (i === 4) assert.match(prompt, /750 Wh/)
  if (i === 7) assert.match(prompt, /保留两位/)
  if (i === 8) assert.match(prompt, /meter.txt/)
  if (i === 9) assert.match(prompt, /换算系数/)
  res.end(
    JSON.stringify({
      message: { content: JSON.stringify(rows[i][1]) },
      prompt_eval_count: 90,
      eval_count: 17,
    }),
  )
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
try {
  const setup = async () => {
    page().setDefaultTimeout(14000)
    await page().setViewportSize({ width: 1240, height: 782 })
  }
  await setup()
  const before = await state()
  const project = before.projectId
  const root = before.projects[0].root
  assert.equal(before.history.length, 0)
  assert.equal(root, join(native.profile, 'projects', '我的工作区'))
  let version = 0
  const note = (text, kind = 'fact', manual = false) =>
    api('memory', { project, version: version++, edit: { action: 'create', kind, manual, text } })
  await note('PV = 光伏', 'term')
  await note('南区光伏电站采用独立电表。')
  await note('此处不共享 PV 资产编号。', 'fact', true)
  await note('与饮水机有关的无关条目。')
  const local = randomUUID()
  await api('model', {
    profile: {
      ...before.profiles[0],
      id: local,
      provider: 'ollama',
      model: 'fixture',
      localPort: server.address().port,
    },
  })
  await waitState(page(), (s) => s.status[local] === '本地模型可用')
  await page().getByLabel('任务目标').fill(goal)
  await button('记忆 2 / 4').click()
  const dialog = page().getByRole('dialog')
  assert.equal(await dialog.getByLabel(/不共享 PV/).isChecked(), false)
  assert.equal(await dialog.getByLabel(/南区光伏/).isChecked(), true)
  await shot('matches')
  await button('使用 2 条记忆').click()
  await button('启动团队').click()
  await dialog.getByLabel(/仅限本地/).check()
  await dialog.locator('.shared-content summary').click()
  assert.doesNotMatch(await dialog.innerText(), /不共享 PV|无关条目/)
  await dialog.locator('button.primary').click()
  await Promise.race([
    arrived.promise,
    delay(15000, undefined, { ref: false }).then(() => {
      throw Error('Missing consultation ' + trace)
    }),
  ])
  await button('暂存任务').click()
  await waitState(page(), (s) => s.run?.shelving)
  assert.equal(await page().getByTitle('紧急停止').count(), 1)
  release.resolve()
  await waitState(page(), (s) => s.run?.stage === 'shelved' && !s.busy)
  const { run } = await state()
  assert.equal(run.spec.smartMemory, true)
  assert.equal(run.spec.dialogueRounds, 3)
  assert.equal(run.spec.memoryIds.length, 2)
  assert.equal(run.recovery.saved, 3)
  assert.match(run.recovery.next, /Researcher 答复 Analyst/)
  await shot('shelved')
  await api('widget')
  const panel = await native.app.waitForEvent('window')
  panel.setDefaultTimeout(10000)
  await panel.locator('.relay.question').waitFor()
  const capturePanel = async (widget, name) => {
    await widget.evaluate(() => document.fonts.ready)
    await widget.screenshot({ path: join(shots, name + '.png'), scale: 'css', omitBackground: true })
  }
  assert.match(await panel.locator('.relay').innerText(), /第2轮 · 转询/)
  assert.match(await panel.locator('.monitor-people').innerText(), /等 Researcher/)
  assert.match(await panel.locator('.monitor-people').innerText(), /待答复/)
  await capturePanel(panel, 'parked')
  await panel.locator('.relay').click()
  await panel.locator('.trace-step').nth(2).waitFor()
  assert.equal(await panel.locator('.trace-step').count(), 3)
  await panel.getByTitle('隐藏正文').click()
  await panel.getByTitle('显示正文').waitFor()
  const hidden = await panel.evaluate(() => window.omni.state())
  assert.doesNotMatch(JSON.stringify(hidden), /原始依据|电表|光伏|显示精度|研究资料|待 Researcher/)
  assert.equal(hidden.backlog, undefined)
  for (const op of ['openPending', 'backlog'])
    await assert.rejects(
      panel.evaluate((op) => window.omni.act(op), op),
      /权限/,
    )
  await panel.getByTitle('显示正文').click()
  await api('widget')
  await note('隔日新增 PV 成本信息。')
  await api('new', '新项目')
  if (!dir) {
    const profile = native.profile
    await native.app.close()
    native = await nativeWindow(profile)
    await setup()
  } else await page().reload()
  await waitState(page(), (s) => s.status[local] === '本地模型可用')
  const fresh = await state()
  assert.notEqual(fresh.projectId, project)
  assert.equal(fresh.backlog, 1)
  assert.doesNotMatch(JSON.stringify(fresh), /750 Wh|换算系数|光伏电站/)
  await button('待继续与待批准').click()
  await page().locator('.backlog .taskresult').waitFor()
  await shot('inbox')
  await page().locator('.backlog .taskresult').first().click()
  await button('从断点继续').click()
  await page().getByRole('dialog').locator('.shared-content summary').click()
  assert.doesNotMatch(await page().getByRole('dialog').innerText(), /隔日新增|无关条目|不共享 PV/)
  await shot('resume')
  assert.equal(trace.length, 3)
  await button('确认续跑').click()
  await waitState(page(), (s) => !s.busy && s.run?.stage === 'approval')
  const { run: r } = await state()
  assert.equal(r.id, run.id)
  assert.equal(r.calls, 10)
  assert.deepEqual(
    trace,
    rows.map(([role]) => role),
  )
  assert.equal(r.restarts, 1)
  assert.deepEqual(
    r.events.flatMap((e) => (e.round ? [e.round] : [])),
    [1, 2, 2, 1, 3, 3],
  )
  assert.deepEqual(await readdir(root), [])
  await api('widget')
  const resumed = await native.app.waitForEvent('window')
  resumed.setDefaultTimeout(10000)
  await resumed.getByRole('button', { name: '交接', exact: true }).click()
  await resumed.getByLabel('按任务查看交接').selectOption('@all')
  assert.equal(
    await resumed.locator('.trace-step').count(),
    r.events.filter((e) => e.exchange && e.exchange !== 'strategy').length,
  )
  assert.match(await resumed.locator('.trace-job').innerText(), /3 次提问 · 3 次答复 · 2 次交付/)
  await capturePanel(resumed, 'all')
  await resumed.getByLabel('按任务查看交接').selectOption('b')
  assert.equal(await resumed.locator('.trace-step').count(), 3)
  assert.match(await resumed.locator('.trace-step').nth(1).innerText(), /0.75 kWh/)
  await resumed.getByLabel('按任务查看交接').selectOption('a')
  const events = resumed.locator('.trace-step')
  assert.equal(await events.count(), 8)
  await capturePanel(resumed, 'trace')
  await events.nth(6).click()
  await page().locator('.event.focused').filter({ hasText: '请保留两位' }).waitFor()
  await page().locator('.event.focused button.reply-context').click()
  await page().locator('.event.focused').filter({ hasText: '报表需要几位小数' }).waitFor()
  await shot('reply')
  await resumed.getByRole('button', { name: /消息 / }).click()
  await capturePanel(resumed, 'history')
  await api('approve', { runId: r.id, accept: true })
  assert.equal(await readFile(join(root, 'meter.txt'), 'utf8'), '0.75 kWh')
  assert.equal((await state()).backlog, 0)
  console.log(
    'OK native ' +
      (dir ? 'reload' : 'restart') +
      ', auto alias selection, nested consultation, drain, cross-project inbox, frozen input, consent, 10 unique calls, 3 Q/A pairs and approved output',
  )
} finally {
  release.resolve()
  await native.app.close()
  server.closeAllConnections()
  server.close()
}
