// End-to-end Windows controls, using a disposable Ollama-format server.
// Hold a known dependency mid-call to check the stop and recovery affordances.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { join, resolve } from 'node:path'
import { mkdir, readFile, readdir } from 'node:fs/promises'
import { waitState, reviewOnly } from './window.mjs'
import { nativeWindow } from './native-window.mjs'

const dir = process.env.OMNI_VERIFY_DIR
const output = resolve('.cache', 'workflow')
await mkdir(output, { recursive: true })
const { app, page } = await nativeWindow(undefined, dir, !!dir)
const state = () => page.evaluate(() => window.omni.state())
const button = (name) => page.getByRole('button', { name, exact: true })
const click = async (name) => button(name).click()
const dialog = page.getByRole('dialog')
const prompts = []
const server = createServer(async (req, res) => {
  if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'flow' }] }))
  if (req.url === '/api/show') return res.end(JSON.stringify({ details: { family: 'fixture' } }))
  if (req.url !== '/api/chat') return res.writeHead(404).end()
  let data = ''
  req.setEncoding('utf8')
  for await (const part of req) data += part
  const text = JSON.parse(data).messages.at(-1).content
  prompts.push(text)
  if (prompts.length === 3) return
  const value = [
    {
      strategy: '整理口径后检查文件。',
      jobs: [
        { id: 'a', role: 'developer', task: '整理计量规范', deps: [], level: 1 },
        { id: 'b', role: 'analyst', task: '核对口径', deps: ['a'], level: 2 },
      ],
    },
    { message: '统一保留两位小数。', files: [{ path: 'units.md', content: '单位为千瓦时。' }] },
    null,
    { message: '核对完成。' },
    {
      approved: true,
      feedback: '结果一致。',
      delivery: '已核对单位。',
      memory: '耗电量的单位采用千瓦时。',
    },
    {
      strategy: 'Verify single step',
      jobs: [{ id: 'a', role: 'developer', task: 'prepare a draft', deps: [], level: 1 }],
    },
    { message: 'first copy', files: [{ path: 'draft.txt', content: 'initial' }] },
    {
      approved: false,
      feedback: 'Please correct the text',
      delivery: 'pending',
      mustChange: ['draft.txt'],
    },
    { message: 'corrected', files: [{ path: 'draft.txt', content: 'corrected' }] },
    { approved: true, feedback: 'Rechecked', delivery: 'final' },
  ][prompts.length - 1]
  res.end(
    JSON.stringify({
      message: { content: JSON.stringify(value) },
      prompt_eval_count: 82,
      eval_count: 15,
    }),
  )
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
async function capture(name, width = 1280) {
  await page.setViewportSize({ width, height: 810 })
  await page.evaluate(() => document.fonts.ready)
  const wide = await page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '.desktop,main,.settings,.note-entry,.notes-header,.brief,dialog,.modalbody,.team-policy,.recovery,.recovery-summary,.summary,.runpage,.suggestion',
      ),
    ]
      .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 2)
      .map((el) => [el.className, el.clientWidth, el.scrollWidth]),
  )
  await page.screenshot({
    path: resolve(output, name + '-' + width + '.png'),
    animations: 'disabled',
    scale: 'css',
  })
  assert.deepEqual(wide, [], name + '-' + width + ' ' + JSON.stringify(wide))
}
const sizes = async (name) => {
  for (const w of [320, 960, 1280]) {
    await capture(name, w)
    if (name === 'roles') {
      const visible = await dialog.locator('.row.end .primary').evaluate((b) => {
        const rect = b.getBoundingClientRect()
        return b.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
      })
      assert.equal(visible, true, 'confirmation at ' + w)
    }
  }
}
try {
  page.setDefaultTimeout(12000)
  await page.setViewportSize({ width: 1280, height: 810 })
  const s = await state()
  assert.equal(s.keys.length + s.history.length, 0)
  const model = randomUUID()
  await page.evaluate((profile) => window.omni.act('model', { profile }), {
    ...s.profiles[0],
    id: model,
    model: 'flow',
    provider: 'ollama',
    localPort: server.address().port,
  })
  await waitState(page, (s) => s.status[model] === '本地模型可用')
  await page
    .getByLabel('任务目标')
    .fill(
      '为社区能源站写一份不超过 100 字的光伏计费公示，只交付 meter.txt。原始读数为 1875 Wh，旧汇总误标成 1875 kWh。单价为每千瓦时 1.20 元，按原始电量计费。草稿先把电量四舍五入再计费，两种算法金额不同。请核清分歧，写明电量、单价、金额与依据。电量和金额展示两位小数。',
    )
  await reviewOnly(page)
  await dialog.getByText(/本机核验 · meter\.txt 最多 100 个非空白字符/).waitFor()
  await sizes('template')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(prompts.length, 0)
  assert.equal((await state()).history.length, 0)
  await click('项目记忆')
  await page.getByRole('textbox', { name: s.projects[0].name }).fill('仅在本机保留的背景')
  await click('保存记忆')
  await button('已同步').waitFor()
  const add = async (kind, text) => {
    await click('新增记忆')
    await dialog.getByLabel('记忆类别').selectOption(kind)
    await dialog.getByLabel('记忆内容').fill(text)
    await click('保存条目')
    await page.locator('.note-entry').filter({ hasText: text }).waitFor()
  }
  await add('decision', '单位统一使用 kWh。')
  await add('rule', '不显示未核算的读数。')
  await page.getByLabel('搜索记忆').fill('未核算')
  await page.getByTitle('归档记忆').click()
  await click('已归档 1')
  await page.getByTitle('恢复记忆').click()
  await click('在用 2')
  await page.getByLabel('搜索记忆').fill('')
  await page.locator('.note-entry').first().getByLabel('编辑记忆').click()
  await dialog.getByLabel('记忆内容').fill('不显示未校验的读数。')
  await dialog.getByLabel(/默认不共享/).check()
  await click('保存条目')
  await sizes('memory')
  await click('深色模式')
  await capture('memory-dark')
  await click('浅色模式')
  await click('工作台')
  await page.getByLabel('任务目标').fill('整理报告单位和小数位数。')
  await click('记忆 2 / 3')
  assert.equal(await dialog.getByLabel(/未校验/).isChecked(), false)
  await click('全选')
  assert.equal(await dialog.getByLabel(/未校验/).isChecked(), true)
  await click('智能匹配')
  assert.match(await dialog.innerText(), /单位/)
  assert.equal(await dialog.getByLabel(/kWh/).isChecked(), true)
  assert.equal(await dialog.getByLabel(/未校验/).isChecked(), false)
  await click('清空')
  await dialog.getByLabel(/kWh/).check()
  await sizes('picker')
  await click('使用 1 条记忆')
  await click('运行限制')
  await dialog.getByLabel('单次模型调用超时').selectOption('10')
  await click('全自主')
  await click('完成')
  await click('调整本轮团队')
  assert.equal(await dialog.getByLabel('自主协商轮数').inputValue(), '3')
  await dialog.getByLabel('自主协商轮数').selectOption('2')
  await click('指定范围')
  for (const row of await page.locator('.rolechoices label').all()) {
    const box = row.locator('input')
    if (!(await box.isDisabled())) await box.setChecked(/Developer|Analyst/.test(await row.innerText()))
  }
  await dialog.getByLabel('指定一次成员问答').check()
  assert.equal(await dialog.getByLabel('每位选中成员都要有任务').isChecked(), true)
  await dialog.getByLabel('提问人').selectOption('analyst')
  assert.equal(await dialog.getByLabel('答复人').inputValue(), 'developer')
  await sizes('roles')
  await dialog.getByLabel('指定一次成员问答').uncheck()
  await click('确定 · 2')
  await click('启动团队')
  await dialog.getByLabel(/仅限本地/).check()
  await dialog.locator('.shared-content summary').click()
  const summary = await dialog.locator('.shared-content').innerText()
  assert.match(summary, /kWh/)
  assert.doesNotMatch(summary, /未校验|本机保留/)
  await click('确认并运行')
  await waitState(page, (s) => s.run?.calls === 3 && prompts.length === 3)
  assert.equal((await state()).run.stage, 'working')
  await page.getByTitle('紧急停止').click()
  await page.locator('.pill.stopped').waitFor()
  await sizes('stopped')
  const stopped = (await state()).run
  assert.equal(stopped.recovery.saved, 2)
  assert.equal(stopped.spec.includeAll, true)
  assert.equal(stopped.spec.dialogueRounds, 2)
  assert.equal(stopped.spec.smartMemory, false)
  assert.equal(stopped.spec.timeoutMinutes, 10)
  await click('从断点继续')
  await dialog.locator('.review-saved summary').click()
  await sizes('recover')
  assert.match(await dialog.innerText(), /单位为千瓦时/)
  await click('取消')
  assert.equal(prompts.length, 3)
  await click('从断点继续')
  await click('确认续跑')
  await page.locator('.pill.approval,.pill.failed').waitFor({ timeout: 90000 })
  const recovered = (await state()).run
  assert.equal(
    recovered.stage,
    'approval',
    JSON.stringify({
      error: recovered.error,
      stage: recovered.stage,
      calls: recovered.calls,
      trace: recovered.events.filter((e) => e.kind === 'issue').map((e) => e.text),
    }),
  )
  assert.match(recovered.commit, /^[0-9a-f]{40,64}$/)
  assert.deepEqual(await readdir(s.projects[0].root), [])
  assert.equal(prompts.length, 5)
  for (const text of prompts) {
    assert.match(text, /kWh/)
    assert.doesNotMatch(text, /未校验|本机保留/)
  }
  assert.ok(prompts[3].includes('两位小数'))
  assert.deepEqual(
    prompts.map((p) => p.match(/^You are .+?\((\w+)\)/)[1]),
    ['leader', 'developer', 'analyst', 'analyst', 'reviewer'],
  )
  await click('批准写入')
  await click('确认写入')
  await page.locator('.pill.done').waitFor()
  assert.equal(await readFile(join(s.projects[0].root, 'units.md'), 'utf8'), '单位为千瓦时。')
  assert.equal((await state()).run.id, stopped.id)
  await page.locator('.suggestion select').selectOption('term')
  await click('加入项目记忆')
  await page.locator('.suggestion small').filter({ hasText: '已保存' }).waitFor()
  await click('项目记忆')
  const latest = (await state()).projects[0].notes[0]
  assert.equal(latest.kind, 'term')
  assert.equal(latest.source, stopped.id)
  assert.equal(latest.manual, true)
  await sizes('source')
  await click('打开记忆来源')
  await page.locator('.delivery').waitFor()
  assert.equal((await state()).run.id, stopped.id)
  assert.equal(await button('加入项目记忆').count(), 0)
  // A rejected proposal consumes the original three calls. No dispatch is
  // allowed until the user previews and confirms the exact increase.
  const op = (name, args) => page.evaluate(([name, args]) => window.omni.act(name, args), [name, args])
  const project = s.projectId
  const spec = {
    goal: 'test cap recovery',
    selected: [],
    folder: '',
    budget: 0,
    calls: 3,
    mode: 'auto',
    parallel: 1,
    localOnly: true,
    workers: ['developer'],
    useMemory: false,
    allowFiles: true,
  }
  const runId = await op('start', {
    project,
    spec,
    models: [model],
    consent: false,
    sharedDigest: (await op('previewShared', { project, spec })).digest,
  })
  await page.locator('.pill.failed').waitFor({ timeout: 60000 })
  assert.equal(prompts.length, 8)
  assert.equal((await state()).run.recovery.extendBy, 37)
  await assert.rejects(op('previewRecovery', { runId }), /上限/)
  await assert.rejects(op('previewRecovery', { runId, additional: 38 }))
  const proof = await op('previewRecovery', { runId, additional: 1 })
  await assert.rejects(
    op('recover', { runId, additional: 2, digest: proof.digest, consent: true }),
    /变化/,
  )
  await click('追加授权')
  assert.equal(await button('确认续跑').isDisabled(), true)
  await dialog.getByLabel('追加调用次数').selectOption('2')
  await button('批准追加 2 次并续跑').waitFor()
  await sizes('renewal')
  await click('取消')
  assert.equal(prompts.length, 8)
  await click('追加授权')
  assert.equal(await dialog.getByLabel('追加调用次数').inputValue(), '')
  await dialog.getByLabel('追加调用次数').selectOption('2')
  await click('批准追加 2 次并续跑')
  await page.locator('.pill.approval,.pill.failed').waitFor({ timeout: 60000 })
  await waitState(page, (s) => s.run.id === runId && s.run?.calls === 5 && !s.busy, 65000)
  const renewed = (await state()).run
  assert.equal(renewed.stage, 'approval', renewed.error)
  assert.equal(renewed.spec.calls, 3)
  assert.equal(renewed.additionalCalls, 2)
  assert.equal(renewed.spec.budget, 0)
  assert.equal(prompts.length, 10)
  assert.deepEqual(await readdir(s.projects[0].root), ['units.md'])
  assert.equal(renewed.changes[0].content, 'corrected')
  await click('用量')
  assert.match(await page.locator('.callstats').innerText(), /5 \/ 5/)
  console.log(
    'OK 25 views, template limits visible and no dispatch on cancel, bound call extension, three memory scopes, edit/archive/restore, actual stop, confirmed incremental recovery, manual write, suggestion provenance',
  )
} finally {
  await app.close()
  server.closeAllConnections()
  server.close()
}
