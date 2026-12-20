// Native UI contract test. Synthetic responses are local fixtures used only
// here to hold the scheduler in specific states for deterministic checks.
import { waitState } from './window.mjs'
import { nativeWindow } from './native-window.mjs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const output = resolve('.cache', 'monitor')
await mkdir(output, { recursive: true })
const dir = process.env.OMNI_VERIFY_DIR
const { app, page } = await nativeWindow(undefined, dir, !!dir)
const send = (page, cmd, data) => page.evaluate(([cmd, data]) => window.omni.act(cmd, data), [cmd, data])
const state = (page) => page.evaluate(() => window.omni.state())
const jobs = [
  { id: 'a', role: 'developer', task: '整理计量单位与精度规则', deps: [], level: 2 },
  { id: 'b', role: 'analyst', task: '核对读数范围并汇总差异', deps: [], level: 1 },
  { id: 'c', role: 'designer', task: '根据核查结果设计报表', deps: ['a', 'b'], level: 1 },
]
const release = Promise.withResolvers()
const server = createServer(async (req, res) => {
  if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'fixture' }] }))
  if (req.url === '/api/show') return res.end(JSON.stringify({ details: { family: 'test' } }))
  if (req.url !== '/api/chat') return res.writeHead(404).end()
  let text = ''
  req.setEncoding('utf8')
  for await (const chunk of req) text += chunk
  const prompt = JSON.parse(text).messages.at(-1).content
  const who = prompt.match(/^You are .+?\((\w+)\)/)[1]
  const data = JSON.parse(prompt.split('\nTEAM DATA:\n')[1].split('\n')[0])
  const integrated = !!data.response || data.discussion?.at(-1)?.exchange === 'answer'
  const answering = prompt.includes('Answer the colleague')
  if (who === 'analyst' && !answering) {
    assert.equal(JSON.parse(text).stream, true)
    res.setHeader('Content-Type', 'application/x-ndjson')
    res.write(
      JSON.stringify({
        done: false,
        message: { thinking: 'do not surface this', content: '{"message":"读数和精度' },
      }) + '\n',
    )
    await release.promise
    return res.end(
      JSON.stringify({
        done: true,
        message: { content: '已核对。"}' },
        prompt_eval_count: 84,
        eval_count: 26,
      }) + '\n',
    )
  }
  if (who === 'developer' && integrated) await release.promise
  const payload = {
    leader: { strategy: '先并行核查单位与读数，再交给设计师汇总。', jobs },
    developer: prompt.includes('Ask your colleague')
      ? { message: '需要保留几位小数？' }
      : integrated
        ? { message: '精度保留两位。' }
        : { message: '精度待确认', ask: { to: 'analyst', question: '需要保留几位小数？' } },
    analyst: { message: answering ? '请保留两位小数并注明单位。' : '读数和精度已核对。' },
    designer: { message: '已整理为两列表格。' },
    reviewer: {
      approved: true,
      feedback: '已核查格式。',
      delivery: '格式符合约定。',
      memory: '保留两位小数。',
    },
  }[who]
  res.end(
    JSON.stringify({
      message: { content: JSON.stringify(payload) },
      prompt_eval_count: 84,
      eval_count: 26,
    }),
  )
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
async function shot(p, name) {
  await p.evaluate(() => document.fonts.ready)
  if (name.startsWith('scale-')) {
    const cdp = await p.context().newCDPSession(p)
    try {
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
      const image = Buffer.from(data, 'base64')
      const css = await p.evaluate(() => ({
        width: innerWidth,
        height: innerHeight,
        dpr: devicePixelRatio,
      }))
      const px = [image.readUInt32BE(16), image.readUInt32BE(20)]
      console.log(name, css, px)
      await writeFile(resolve(output, name + '.png'), image)
      assert.ok(Math.abs(px[0] - css.width * css.dpr) < 4 && Math.abs(px[1] - css.height * css.dpr) < 4)
    } finally {
      await cdp.detach()
    }
  } else
    await p.screenshot({ path: resolve(output, name + '.png'), animations: 'disabled', scale: 'css' })
}
async function fits(p) {
  const info = await p.evaluate(() => {
    const el = document.querySelector('.monitor')
    const overflow = [
      ...el.querySelectorAll(
        '.monitor-foot,.monitor-head,.person,.meter,.monitor-tabs,.monitor-goal,.panel-thread,.panel-entry',
      ),
    ]
      .filter((e) => e.clientWidth + 2 < e.scrollWidth)
      .map((e) => [e.className, e.clientWidth, e.scrollWidth])
    const r = el.getBoundingClientRect()
    const hidden = [...el.querySelectorAll('.monitor-foot button,.monitor-head button')]
      .filter((e) => {
        const b = e.getBoundingClientRect()
        const at = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
        return (
          !e.contains(at) ||
          b.top < r.top - 1 ||
          b.left < r.left - 1 ||
          b.right > r.right + 1 ||
          b.bottom > r.bottom + 1
        )
      })
      .map((e) => e.title || e.innerText)
    return {
      w: innerWidth,
      h: innerHeight,
      overflow,
      hidden,
      vertical: el.scrollHeight > el.clientHeight + 2,
    }
  })
  assert.deepEqual([info.overflow, info.hidden, info.vertical], [[], [], false], JSON.stringify(info))
  console.log('fits', info.w, info.h)
}
try {
  page.setDefaultTimeout(9000)
  await page.setViewportSize({ width: 1320, height: 794 })
  const s = await state(page)
  const id = randomUUID()
  await send(page, 'model', {
    profile: {
      ...s.profiles[0],
      id,
      provider: 'ollama',
      model: 'fixture',
      localPort: server.address().port,
    },
  })
  await waitState(page, (s) => s.status[id] === '本地模型可用')
  await send(page, 'widget')
  const panel = await app.waitForEvent('window')
  panel.setDefaultTimeout(8000)
  const spec = {
    goal: '核对车间能源计量表的单位、精度与读数范围，整理成报表。',
    mode: 'guided',
    selected: [],
    budget: 0,
    calls: 12,
    parallel: 2,
    folder: '',
    useMemory: false,
    allowFiles: false,
    localOnly: true,
    workers: jobs.map((j) => j.role),
    includeAll: true,
    consultation: { from: 'developer', to: 'analyst' },
  }
  const { digest } = await send(page, 'previewShared', { project: s.projectId, spec })
  await send(page, 'start', {
    spec,
    project: s.projectId,
    models: [id],
    sharedDigest: digest,
    consent: false,
  })
  await panel.locator('.last').filter({ hasText: '请保留两位小数' }).waitFor()
  await page.locator('.live-lines .row').nth(1).waitFor()
  await panel
    .locator('.person.running')
    .filter({ hasText: /已收 \d+ B/ })
    .waitFor()
  await page
    .locator('.live-lines')
    .filter({ hasText: /已收 \d+ B/ })
    .waitFor()
  for (const surface of [page, panel]) {
    const { run } = await state(surface)
    assert.equal(run.events.filter((e) => e.route?.receivedBytes).length, 1)
    assert.doesNotMatch(JSON.stringify(run), /do not surface this|读数和精度/)
  }
  await shot(page, 'team')
  await shot(panel, 'people')
  assert.equal(await panel.locator('.monitor-people .person').count(), 5)
  assert.equal(await panel.locator('.monitor-people .person.running').count(), 2)
  await fits(panel)
  for (const scale of [0.85, 1.3, 1]) {
    await send(panel, 'zoom', scale)
    await waitState(panel, (s) => s.scale === scale)
    await panel.waitForTimeout(180)
    await fits(panel)
    await shot(panel, 'scale-' + scale)
  }
  await panel.getByRole('button', { name: '查看 Developer 的往来消息' }).click()
  const entries = panel.locator('.panel-entry')
  assert.equal(await entries.count(), 3)
  assert.match(await entries.first().innerText(), /请保留两位小数/)
  await shot(panel, 'filtered')
  await page.getByRole('button', { name: '团队角色', exact: true }).click()
  await entries.first().getByRole('button').click()
  await page.locator('.event.focused').waitFor()
  assert.match(await page.locator('.event.focused').innerText(), /请保留两位小数/)
  assert.equal(await page.getByLabel('按子任务筛选').inputValue(), '@developer')
  assert.equal(await page.locator('.event.message').count(), 3)
  await shot(page, 'focused')
  const reply = (await state(page)).run.events.find((e) => e.exchange === 'answer')
  await page.locator('.event.focused button.event-model').click()
  const receipt = page.locator('.callitem.targeted[open]')
  await receipt.waitFor()
  assert.match(await receipt.innerText(), new RegExp('#' + reply.sourceCall + ' .*答复问题'))
  await shot(page, 'receipt')
  await receipt.getByRole('button', { name: '回到这条消息' }).click()
  await page.locator('.event.focused').waitFor()
  assert.match(await page.locator('.event.focused').innerText(), /请保留两位小数/)
  assert.equal(await page.getByLabel('按子任务筛选').inputValue(), '@developer')
  await panel.getByTitle('折叠').click()
  await panel.locator('.mini-relay').waitFor()
  assert.match(
    await panel.locator('.mini-relay').getAttribute('aria-label'),
    /Analyst → Developer · 答复/,
  )
  assert.doesNotMatch(JSON.stringify(await state(panel)), /车间|请保留|读数|小数|整理计量/)
  await fits(panel)
  await shot(panel, 'relay-mini')
  await panel.getByTitle('展开').click()
  await panel.getByTitle('隐藏正文').click()
  await panel.getByTitle('显示正文').waitFor()
  assert.doesNotMatch(JSON.stringify(await state(panel)), /车间|请保留|读数|小数|整理计量/)
  await shot(panel, 'privacy')
  assert.ok((await state(page)).run.spec.goal.includes('车间'))
  await panel.getByTitle('折叠').click()
  await panel.locator('.mini').waitFor()
  await panel.getByTitle('暂停派发').click()
  await panel.getByTitle('恢复', { exact: true }).waitFor()
  await fits(panel)
  assert.equal(await panel.locator('.mini-relay').count(), 0)
  await shot(panel, 'mini')
  assert.equal(await panel.getByTitle('紧急停止').isVisible(), true)
  await panel.getByTitle('恢复', { exact: true }).click()
  await panel.getByTitle('展开').click()
  await panel.getByTitle('显示正文').click()
  await page.getByRole('button', { name: '查看 Analyst 的往来消息' }).click()
  await page.locator('.transcript option[value="@analyst"]').waitFor({ state: 'attached' })
  assert.equal(await page.getByLabel('按子任务筛选').inputValue(), '@analyst')
  release.resolve()
  await page.locator('.pill.done').waitFor({ timeout: 25000 })
  const end = await state(page)
  assert.equal(end.run.calls, 7)
  assert.ok(!end.run.events.some((e) => e.route?.receivedBytes))
  assert.match(JSON.stringify(end.run), /读数和精度已核对/)
  assert.doesNotMatch(JSON.stringify(end.run), /do not surface this/)
  assert.equal(end.run.events.filter((e) => e.route?.activity === 'consult').length, 1)
  assert.equal(end.run.events.filter((e) => e.exchange === 'question').length, 1)
  const messages = end.run.events.filter((e) => e.kind === 'message')
  await panel.getByRole('button', { name: /消息 \d+/ }).click()
  await panel.locator('.panel-entry').first().filter({ hasText: '已核查格式' }).waitFor()
  assert.equal(await entries.count(), messages.length)
  for (const e of messages) assert.ok((await entries.allTextContents()).some((c) => c.includes(e.text)))
  await shot(panel, 'thread')
  await fits(panel)
  console.log(
    'OK exact event parity, member filters, native jump, concealed payload, collapse, pause/resume',
  )
} finally {
  release.resolve()
  await app.close()
  server.closeAllConnections()
  server.close()
}
