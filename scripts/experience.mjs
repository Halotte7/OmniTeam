// Drive the native window, its real scheduler, and real file approval. Only the
// model transport is a deterministic loopback fixture; never use a saved profile.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdir, readdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { nativeWindow } from './native-window.mjs'
import { waitState, button } from './window.mjs'

const dir = process.env.OMNI_VERIFY_DIR
const capture = resolve('.cache', 'experience')
await mkdir(capture, { recursive: true })
const result = [
  '# 月度用电概览',
  '本月用电 **820 kWh**，比上月减少 **180 kWh**。',
  '',
  '| 指标 | 上月 | 本月 |',
  '| --- | ---: | ---: |',
  '| 用电量 | 1,000 kWh | 820 kWh |',
  '| 日均用电 | 32.26 kWh | 27.33 kWh |',
  '',
  '## 核对方法',
  '1. 先统一电量单位，再比较两个月的总量。',
  '2. 月份天数不同，同时对比日均值。',
  '',
  '```python',
  'reduction = (1000 - 820) / 1000',
  'print(f"{reduction:.0%}")',
  '```',
  '<img src="https://example.invalid/private">',
  '[本地资料](file:///private)',
].join('\n')
const goals = [
  '对比两个月的用电情况，整理一份简报。',
  '整理车间的节能建议，分别交付措施清单和核对说明。',
  '制定本周设备巡检计划。',
  '核对各车间的工时记录，输出简短摘要。',
]
const files = [
  { path: 'actions.md', content: '# 车间节能清单\n\n- 检查待机负荷\n- 记录夜间运行时长\n' },
  { path: 'checks.txt', content: '核对上月和当月的电表读数。\n' },
]
const seen = []
let allow, reached
const submitted = new Promise((done) => {
  reached = done
})
const wait = new Promise((done) => {
  allow = done
})
const server = createServer(async (req, res) => {
  if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'experience' }] }))
  if (req.url === '/api/show') return res.end(JSON.stringify({ details: { family: 'fixture' } }))
  if (req.url !== '/api/chat') return res.writeHead(404).end()
  req.setEncoding('utf8')
  let data = ''
  for await (const chunk of req) data += chunk
  const prompt = JSON.parse(data).messages.at(-1).content
  const n = goals.findIndex((g) => prompt.includes(g))
  const role = prompt.includes('Plan the smallest')
    ? 'leader'
    : prompt.includes('Independently verify')
      ? 'reviewer'
      : 'analyst'
  seen.push([n, role])
  if (n === 1 && role === 'analyst') {
    reached()
    await wait
  }
  const reply =
    role === 'leader'
      ? {
          strategy: '先核对资料，再整理交付内容。',
          jobs: [
            {
              id: 'a',
              role: 'analyst',
              task: n === 1 ? '整理车间节能清单和核对说明' : '核算并汇总主要指标',
              deps: [],
              level: 1,
            },
          ],
        }
      : role === 'reviewer'
        ? {
            approved: true,
            feedback: '已核对。',
            delivery: [result, '两份文档已审核。', '巡检计划已整理。', '工时已核对。'][n],
          }
        : {
            message: '已按要求核对并整理。',
            files: n === 1 ? files : n === 2 ? [{ path: 'plan.md', content: '巡检计划' }] : [],
          }
  res.end(
    JSON.stringify({
      message: { content: JSON.stringify(reply) },
      prompt_eval_count: 19,
      eval_count: 8,
    }),
  )
}).listen(0, '127.0.0.1')
await once(server, 'listening')
let app, failurePage
try {
  const session = await nativeWindow(undefined, dir, !!dir)
  app = session.app
  failurePage = session.page
  const { page, profile } = session
  page.setDefaultTimeout(12000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => button(page, name)
  const click = (name) => btn(name).click()
  const state = () => page.evaluate(() => window.omni.state())
  const act = (op, data) => page.evaluate(([op, data]) => window.omni.act(op, data), [op, data])
  const goal = page.getByLabel('任务目标', { exact: true })
  const list = page.locator('.task-browser')
  const search = page.getByRole('searchbox')
  const snaps = []
  const size = async (width = 1280, height = 800) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
    })
  }
  const snap = async (name, width = 1280, height = 800) => {
    await size(width, height)
    const issues = await page.evaluate(() => {
      const selectors =
        'main,header,nav,.runpage,.work,.runtitle,.runbody,.task-line,.tasks,.task-open,.answer,.answer-snippet,.tabs,.run-phases,.detail,.person,.controls,.composer,.compose-tools,.intro,.file-tools,.delta,.receipt,.work>.approval,.modalbody,.task-preview,.filters'
      const out = [...document.querySelectorAll(selectors)]
        .filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2)
        .map((e) => [e.className || e.tagName, e.clientWidth, e.scrollWidth])
      for (const el of document.querySelectorAll(
        '.runtitle .controls button,.runtitle .export-action,.work>.approval button,.runtitle .follow-action,.runtitle .copy-button',
      )) {
        if (!el.clientWidth || document.querySelector('dialog[open]')) continue
        const r = el.getBoundingClientRect()
        if (!el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)))
          out.push(['obscured', el.innerText || el.title])
        if (!el.innerText.trim() && !el.querySelector('svg')?.clientWidth) out.push(['blank', el.title])
      }
      return out
    })
    const key = name + '-' + width
    await page.screenshot({ path: join(capture, key + '.png'), animations: 'disabled', scale: 'css' })
    snaps.push(key)
    if (issues.length) errors.push([key, issues])
  }
  const views = async (name) => {
    for (const [w, h] of [
      [1280, 800],
      [960, 620],
      [780, 640],
      [390, 700],
      [320, 650],
    ])
      await snap(name, w, h)
    await size()
  }
  await size()
  const initial = await state()
  const project = initial.projectId
  const root = initial.projects[0].root
  assert.equal(root, join(profile, 'projects', '我的工作区'))
  assert.equal(initial.keys.length + initial.history.length, 0)
  assert.equal(initial.profiles.length, 1)
  const id = randomUUID()
  const base = initial.profiles[0]
  await act('remove', base.id)
  await act('model', {
    profile: { ...base, id, provider: 'ollama', model: 'experience', localPort: server.address().port },
  })
  await waitState(page, (s) => s.status[id] === '本地模型可用')
  await click('折叠侧栏')
  await snap('fold')
  await click('展开侧栏')
  await size(390, 700)
  await click('展开导航')
  assert.ok(await page.locator('main').evaluate((el) => el.inert))
  await page.keyboard.press('Escape')
  await page.locator('.show-rail').waitFor({ state: 'detached' })
  await size()
  await click('半自主')
  await snap('modes')
  await snap('modes', 320, 650)
  await size()
  await page.keyboard.press('Escape')
  await click('运行限制')
  const calls = page.getByLabel('调用上限（含重试）')
  await calls.fill('43')
  assert.ok(await btn('完成').isDisabled())
  await page.keyboard.press('Escape')
  await click('调整限制')
  await calls.fill('12')
  await click('完成')
  await click('对比方案')
  assert.ok((await goal.inputValue()).includes('方案 A'))
  assert.equal(seen.length, 0)
  await goal.fill(goals[0])
  for (const mode of ['light', 'dark']) {
    if (mode === 'dark') {
      await click('深色模式')
      await page.locator('.desktop.dark').waitFor()
    }
    await snap('ready-' + mode)
    const shortcut = page.locator('.compose-tools .primary kbd')
    assert.ok(await shortcut.isVisible())
    const contrast = await shortcut.evaluate((el) => {
      const style = getComputedStyle(el)
      const parent = getComputedStyle(el.closest('button'))
      return {
        clear: style.backgroundColor === 'rgba(0, 0, 0, 0)',
        inherits: style.color === parent.color,
        legible: style.color !== parent.backgroundColor,
      }
    })
    assert.deepEqual(contrast, { clear: true, inherits: true, legible: true })
  }
  await click('浅色模式')
  await page.locator('.desktop:not(.dark)').waitFor()
  await goal.press('Control+Enter')
  const done = await waitState(page, (s) => !s.busy && s.run?.stage === 'done')
  assert.equal(done.run.result, result)
  assert.equal(seen.length, 3)
  await page.locator('.answer-table table').waitFor()
  assert.equal(await page.locator('.answer img,.answer a,.answer script').count(), 0)
  assert.equal(
    await page
      .locator('.tabs')
      .getByText(/文件变更/)
      .count(),
    0,
  )
  await views('result')
  // Exercise clipboard payloads without touching the user's system clipboard.
  await page.evaluate(() => {
    window.writes = []
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async (value) => {
        window.writes.push(value)
      },
      configurable: true,
    })
  })
  await click('复制结果')
  await click('复制代码')
  const copied = await page.evaluate(() => window.writes)
  assert.equal(copied[0], result)
  assert.equal(copied[1], result.split('```python\n')[1].split('\n```')[0])
  await page.evaluate(() => {
    delete navigator.clipboard.writeText
  })
  await click('查看原文')
  assert.equal(await page.locator('.answer').textContent(), result)
  await click('阅读视图')
  await assert.rejects(act('saveAnswer', { runId: done.run.id, path: join(root, 'wrong.txt') }))
  await click('保存结果')
  await btn('打开结果目录').waitFor()
  const exported = await readdir(join(profile, 'reports'))
  assert.equal(exported.length, 1)
  assert.equal(await readFile(join(profile, 'reports', exported[0]), 'utf8'), result)
  assert.deepEqual(await readdir(root), [])
  await page.locator('.runbody').evaluate((el) => {
    el.scrollTop = el.scrollHeight
  })
  await snap('result-end')
  await click('继续协作')
  assert.equal(await goal.inputValue(), '')
  await page.locator('.reference').waitFor()
  await click('新任务')
  const draft = '给项目追加简短说明，草稿不能丢失。'
  await goal.fill(draft)
  await click('半自主')
  await click('全自主')
  await page.locator('.recent-tasks .task-open').click()
  await click('返回草稿')
  assert.equal(await goal.inputValue(), draft)
  assert.equal(await btn('半自主').count(), 1)
  await click('新建或打开项目')
  await page.getByLabel('项目名称', { exact: true }).fill('第二项目')
  await page.getByLabel('项目名称', { exact: true }).press('Enter')
  const second = await waitState(page, (s) => s.projectId !== project)
  // The worker can answer state() just before WebView2 commits the new project.
  // Verify the draft on the very first render of the matching project header.
  const projectVisible = (name) => page.locator('header .project').filter({ hasText: name }).waitFor()
  await projectVisible('第二项目')
  assert.equal(await goal.inputValue(), '')
  await assert.rejects(act('taskPreview', { project: second.projectId, runId: done.run.id }), /不可用/)
  await assert.rejects(act('taskPreview', { project, runId: done.run.id }), /已切换/)
  await assert.rejects(act('search', { project, text: '', filter: 'all' }), /已切换/)
  await goal.fill('另一项目的草稿')
  await click('切换到 我的工作区')
  await waitState(page, (s) => s.projectId === project)
  await projectVisible('我的工作区')
  await click('返回草稿')
  assert.equal(await goal.inputValue(), draft)
  await click('切换到 第二项目')
  await waitState(page, (s) => s.projectId === second.projectId)
  await projectVisible('第二项目')
  assert.equal(await goal.inputValue(), '另一项目的草稿')
  await click('切换到 我的工作区')
  await waitState(page, (s) => s.projectId === project)
  await projectVisible('我的工作区')
  await click('新任务')
  await goal.fill(goals[1])
  await click('启动团队')
  const current = await waitState(page, (s) => s.busy && s.run.stage === 'working')
  await Promise.race([
    submitted,
    page.waitForTimeout(8000).then(() => {
      throw Error('Worker did not start')
    }),
  ])
  await views('running')
  await click('团队详情')
  assert.equal(await page.locator('.detail:visible').count(), 0)
  await click('团队详情')
  await page.keyboard.press('Control+k')
  await list.waitFor()
  assert.ok(await search.evaluate((el) => document.activeElement === el))
  await search.fill('820 kWh')
  assert.equal(await list.locator('.item-title small mark').textContent(), '820 kWh')
  assert.doesNotMatch(await list.locator('.item-title small').innerText(), /\*\*|\|/)
  await list.locator('.task-open').filter({ hasText: goals[0] }).click()
  await list.locator('.preview-copy').waitFor()
  assert.ok((await list.locator('.preview-copy table').textContent()).includes('820 kWh'))
  assert.equal(await list.locator('.preview-copy img,.preview-copy a').count(), 0)
  await assert.rejects(act('saveAnswer', { runId: done.run.id }), /重新打开/)
  assert.equal((await state()).run.id, current.run.id)
  await snap('preview')
  await snap('preview', 320)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await click('返回进行中的任务')
  assert.equal(seen.length, 5)
  assert.equal((await state()).busy, true)
  await page.keyboard.press('Control+n')
  const pending = '下一轮需要整理的内容'
  await goal.fill(pending)
  await goal.press('Control+Enter')
  assert.ok(await btn('启动团队').isDisabled())
  assert.equal((await state()).run.id, current.run.id)
  assert.equal(seen.length, 5)
  await snap('writing')
  await snap('writing', 320, 650)
  await size()
  await click('返回当前任务')
  await click('返回草稿')
  assert.equal(await goal.inputValue(), pending)
  allow()
  await waitState(page, (s) => s.run?.stage === 'approval')
  await page.locator('.editing-next .pill.approval').waitFor()
  assert.equal(await goal.inputValue(), pending)
  assert.equal(seen.length, 6)
  await click('启动团队')
  await btn('确认并运行').waitFor()
  await page.keyboard.press('Escape')
  await click('返回当前任务')
  await btn('批准写入').waitFor()
  await assert.rejects(act('saveAnswer', { runId: current.run.id }), /已完成/)
  assert.deepEqual(await readdir(root), [])
  await views('approval')
  await click('全部收起')
  assert.equal(await page.locator('.delta pre').count(), 0)
  await page.getByLabel('定位文件').selectOption('1')
  assert.equal(await page.locator('.delta pre').count(), 1)
  assert.ok((await page.locator('.delta pre').innerText()).includes('核对上月'))
  await click('拒绝')
  await click('继续核对')
  assert.equal((await state()).run.stage, 'approval')
  await click('批准写入')
  await click('取消')
  assert.deepEqual(await readdir(root), [])
  await click('批准写入')
  await click('确认写入')
  await waitState(page, (s) => s.run?.stage === 'done')
  for (const f of files) assert.equal(await readFile(join(root, f.path), 'utf8'), f.content)
  await snap('files')
  await click('新任务')
  await click('恢复上一份草稿')
  assert.equal(await goal.inputValue(), pending)
  await click('共享文件')
  const paths = page.getByLabel('按路径筛选')
  await paths.fill('no-matching-file')
  await page.getByText('没有匹配的文件', { exact: true }).waitFor()
  await paths.fill('checks')
  await page.getByLabel('checks.txt').waitFor()
  await paths.press('Enter')
  await click('确定 · 1')
  await click('移除共享文件 checks.txt')
  assert.equal(seen.length, 6)
  await goal.fill(goals[2])
  await goal.press('Control+Enter')
  await waitState(page, (s) => s.run?.stage === 'approval')
  await click('新任务')
  await goal.fill(goals[3])
  await goal.press('Control+Enter')
  await waitState(page, (s) => s.history.length === 4 && s.run?.stage === 'done')
  await click('新任务')
  await views('home')
  await click('深色模式')
  await page.locator('.desktop.dark').waitFor()
  await snap('home-dark')
  await click('查看全部')
  await views('list-dark')
  await click('浅色模式')
  await page.locator('.desktop:not(.dark)').waitFor()
  await snap('list')
  await click('待处理')
  await list.locator('.task-open').filter({ hasText: goals[2] }).waitFor()
  assert.equal(await list.locator('.task-entry').count(), 1)
  await click('待处理')
  assert.equal(await list.locator('.task-entry').count(), 1)
  await search.fill('完全不存在的关键词')
  await btn('清除筛选').waitFor()
  await click('清除筛选')
  await click('已完成')
  await list.locator('.task-open').filter({ hasText: goals[1] }).waitFor()
  assert.equal(await list.locator('.task-entry').count(), 3)
  await search.press('ArrowDown')
  await search.press('ArrowDown')
  await search.press('Enter')
  await list.waitFor({ state: 'hidden' })
  assert.equal((await state()).run.spec.goal, goals[1])
  await click('返回任务列表')
  await search.fill('工时记录')
  await search.press('Enter')
  await list.waitFor({ state: 'hidden' })
  assert.equal((await state()).run.spec.goal, goals[3])
  await click('返回任务列表')
  assert.equal(await search.inputValue(), '工时记录')
  await search.press('Escape')
  await click('待处理')
  await list.locator('.task-open').filter({ hasText: goals[2] }).click()
  await click('拒绝')
  await click('确认拒绝')
  await waitState(page, (s) => s.run?.stage === 'rejected')
  await page.locator('.run-more summary').click()
  await btn('删除本轮记录').waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.run-more[open]').count(), 0)
  await page.locator('.run-more summary').click()
  await click('删除本轮记录')
  await page.keyboard.press('Escape')
  assert.equal((await state()).history.length, 4)
  assert.deepEqual(
    (await readdir(root)).sort(),
    files.map((f) => f.path),
  )
  assert.equal(seen.length, 12)
  assert.ok(seen.every(([n]) => n >= 0))
  if (process.argv.includes('--long-list')) {
    for (let n = 1; n <= 18; n++) {
      await click('新任务')
      await goal.fill(goals[3] + ' 批次 ' + n)
      await goal.press('Control+Enter')
      const next = await waitState(page, (s) => s.history.length === 4 + n && !s.busy)
      assert.equal(next.run.stage, 'done')
      await page.locator('.delivery').waitFor()
    }
    assert.equal(seen.length, 66)
    await click('任务列表')
    await click('全部')
    await list.locator('.task-open').filter({ hasText: '批次 18' }).waitFor()
    assert.equal(await list.locator('.task-open').count(), 20)
    for (const width of [1280, 320]) {
      await size(width, 640)
      await search.focus()
      if (width === 320) await search.press('ArrowDown')
      await search.press('ArrowUp')
      await list.locator('.pointed .task-open').filter({ hasText: goals[2] }).waitFor()
      await snap('list-end', width, 640)
      const bar = await list.locator('.list-bar').boundingBox()
      const field = await search.boundingBox()
      const last = await list.locator('.pointed .task-open').boundingBox()
      assert.ok(field.y >= 0 && field.y + field.height <= 640)
      assert.ok(last.y >= bar.y + bar.height && last.y + last.height <= 641)
      const first = list.locator('.item-title > span').first()
      assert.ok(await first.evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
    }
    await click('下一页')
    await list.locator('.task-open').filter({ hasText: goals[0] }).waitFor()
    assert.equal(await list.locator('.task-open').count(), 2)
    assert.ok(await btn('下一页').isDisabled())
    await click('上一页')
    await list.locator('.task-open').filter({ hasText: '批次 18' }).waitFor()
    await search.fill('工时记录')
    await list.locator('.item-title mark').first().waitFor()
    assert.equal(await list.locator('.task-open').count(), 19)
    assert.equal(await list.locator('.pagination').count(), 0)
    assert.equal(seen.length, 66)
    console.log(
      'OK 22 tasks from 66 loopback calls, paging, pinned search and keyboard visibility at both widths',
    )
  }
  assert.equal(await page.locator('.toast').count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'OK',
    snaps.length,
    'native views with a 4-task base scenario, 2 projects, 12 initial loopback calls, draft recovery, search by result, keyboard, busy preview, safe reading, 2 files verified, cancelled and declined writes',
  )
} catch (e) {
  if (app) {
    const page = failurePage
    if (page) await page.screenshot({ path: join(capture, 'failure.png') }).catch(() => {})
  }
  throw e
} finally {
  allow()
  if (app) await app.close()
  server.close()
  server.closeAllConnections()
}
