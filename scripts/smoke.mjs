import assert from 'node:assert/strict'
import { readFile, writeFile, unlink } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { launch, snap, button, waitState } from './window.mjs'

// Disposable contract fixture for the external Ollama service. Never bundled.
let sent = 0
const mock = createServer(async (req, res) => {
  if (req.url === '/api/show') return res.end(JSON.stringify({ details: { family: 'fixture' } }))
  if (req.url === '/api/tags')
    return res.end(
      JSON.stringify({
        models: [{ name: 'fixture' }, { name: 'fixture-review' }, { name: 'new-after-task' }],
      }),
    )
  let body = ''
  for await (const b of req) body += b
  const text = JSON.parse(body).messages[0].content
  sent++
  const send = (data) => {
    if (!res.destroyed)
      res.end(
        JSON.stringify({
          message: { content: JSON.stringify(data) },
          prompt_eval_count: 7,
          eval_count: 3,
        }),
      )
  }
  if (text.includes('Independently verify'))
    return send({ approved: true, feedback: 'ok', delivery: 'check', memory: 'next run' })
  if (text.includes('Plan the smallest'))
    return send({
      strategy: 'plan',
      jobs: [{ id: 'a', role: 'developer', task: 'write', deps: [], level: 1 }],
    })
  setTimeout(
    () => send({ message: 'proposal', files: [{ path: 'readme.md', content: 'reviewed' }] }),
    1200,
  )
})
await new Promise((r, j) => mock.once('error', j).listen(0, '127.0.0.1', r))
let app
try {
  const session = await launch()
  app = session.app
  const { page, profile } = session
  page.setDefaultTimeout(6000)
  const state = () => page.evaluate(() => window.omni.state())
  const act = (type, data) => page.evaluate(([op, d]) => window.omni.act(op, d), [type, data])
  const check = async (label) => {
    assert.equal(await page.locator('.toast').count(), 0, label)
    console.log('OK', label)
  }
  await button(page, '我的工作区').click()
  await button(page, '新建项目').click()
  await page.getByPlaceholder('例如 社区图书馆').fill('集成验收')
  await button(page, '创建项目').click()
  await button(page, '集成验收').waitFor()
  const root = (await state()).projects[0].root
  assert.ok(root.startsWith(profile))
  await writeFile(join(root, 'input.txt'), '本地输入')
  await button(page, '共享文件').click()
  await page.getByText('input.txt', { exact: true }).check()
  await page.locator('.task-panel .primary').click()
  await check('project and selective context')
  await button(page, '项目记忆').click()
  await page.getByRole('textbox', { name: '集成验收' }).fill('记忆持久化')
  await button(page, '保存记忆').click()
  await button(page, '已同步').waitFor()
  await button(page, '团队角色').click()
  await button(page, '新建角色').click()
  await page.locator('dialog input[type=text],dialog input:not([type])').first().fill('校对')
  await page.locator('dialog textarea').fill('校验中文标点')
  await button(page, '保存角色').click()
  await page.getByText('校对', { exact: false }).first().waitFor()
  await check('persisted roles and memory')
  await button(page, '模型连接').click()
  await button(page, '添加模型').click()
  const editor = page.locator('.connection-editor')
  await editor.getByLabel(/缺价时自动查/).uncheck()
  await editor.getByLabel('模型 ID', { exact: true }).fill('unit-api')
  const fixtureKey = 'dummy-value-integration-864236'
  await editor.locator('input[type=password]').fill(fixtureKey)
  await button(page, '自定义单价').click()
  await editor.getByLabel('输入单价').fill('0.055')
  await editor.getByLabel('输出单价').fill('0.25')
  await button(page, '保存连接').click()
  await page.getByRole('heading', { name: 'OpenAI / unit-api' }).waitFor()
  const snapshot = await state()
  assert.ok(!JSON.stringify(snapshot).includes(fixtureKey))
  assert.equal(snapshot.keys.length, 1)
  assert.equal(snapshot.profiles.find((p) => p.model === 'unit-api').input, 0.055)
  const dbPath = join(profile, 'omniteam.db')
  for (const path of [dbPath, dbPath + '-wal'])
    if (existsSync(path)) assert.equal((await readFile(path)).includes(fixtureKey), false)
  await check('encrypted test credential, no plaintext in state, DB or WAL')
  for (const p of snapshot.profiles) await act('remove', p.id)
  await button(page, '添加模型').click()
  await button(page, '本地').click()
  await editor.getByLabel('Ollama 本机端口').fill(String(mock.address().port))
  await editor.getByRole('option', { name: 'fixture', exact: true }).click()
  await button(page, '保存连接').click()
  await page.getByRole('heading', { name: 'Ollama / fixture' }).waitFor()
  const reviewerId = await page.evaluate(async () => {
    const s = await window.omni.state()
    const id = crypto.randomUUID()
    await window.omni.act('model', { profile: { ...s.profiles[0], id, model: 'fixture-review' } })
    return id
  })
  await waitState(page, (s) => s.status[reviewerId] === '本地模型可用')
  assert.equal((await state()).status[reviewerId], '本地模型可用')
  await button(page, '工作台').click()
  await page.getByText('2 个候选模型', { exact: true }).waitFor()
  await button(page, '调整本轮团队').click()
  await page.locator('.model-assignments summary').click()
  await page.getByLabel('Reviewer 本轮模型').selectOption(reviewerId)
  await page.screenshot({ path: '.cache/assigned-wide.png', scale: 'css' })
  assert.ok(await page.locator('.model-assignments[open]').count())
  await page.locator('.modalbody button.primary').click()
  assert.equal(
    await button(page, '移除共享文件 input.txt').count(),
    1,
    'Keep the selected file through settings navigation',
  )
  assert.equal(await button(page, '移除共享文件 input.txt').innerText(), 'input.txt')
  const panelPromise = app.waitForEvent('window')
  await button(page, '悬浮挂件').click()
  const panel = await panelPromise
  panel.setDefaultTimeout(6000)
  await panel.waitForSelector('.monitor')
  if (app.evaluate)
    assert.equal(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some((w) => w.isAlwaysOnTop()),
      ),
      true,
    )
  const width = await page.evaluate(() => innerWidth)
  await panel.getByTitle('放大').click()
  await waitState(page, (s) => s.scale > 1)
  assert.equal(await page.evaluate(() => innerWidth), width)
  const testGoal = '文件测试 ' + '在受控目录完成示例。'.repeat(34) + '\n结束'
  const run = async (checkSharing = false) => {
    await page.getByLabel('任务目标').fill(testGoal)
    await button(page, '启动团队').click()
    if (checkSharing) {
      await page.locator('.shared-content summary').click()
      const details = await page.locator('.shared-content').innerText()
      assert.match(details, /记忆持久化/)
      assert.match(details, /input.txt/)
      assert.match(details, /本地输入/)
      await assert.rejects(
        panel.evaluate(() => window.omni.act('previewShared', {})),
        /监视器无此权限/,
      )
      await page.screenshot({ path: '.cache/sharing-preview.png', scale: 'css' })
      const submitBox = await button(page, '确认并运行').boundingBox()
      assert.ok(submitBox && submitBox.y + submitBox.height <= (await page.evaluate(() => innerHeight)))
      const beforeSize = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
      await page.setViewportSize({ width: 320, height: 720 })
      assert.ok(await page.locator('.task-panel').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
      await page.screenshot({ path: '.cache/sharing-320.png', scale: 'css' })
      await page.setViewportSize(beforeSize)
      await writeFile(join(root, 'input.txt'), '更新过的文件')
    }
    await page.getByLabel('仅限本地', { exact: false }).check()
    if (checkSharing) {
      await button(page, '确认并运行').click()
      await page.locator('.preview-issue').waitFor()
      assert.match(await page.locator('.preview-issue').innerText(), /共享内容已变化/)
      assert.equal(sent, 0)
      assert.equal((await state()).history.length, 0)
      assert.ok(await button(page, '确认并运行').isDisabled())
      await button(page, '重新预览').click()
      await page.locator('.shared-content summary').click()
      assert.match(await page.locator('.shared-content').innerText(), /更新过的文件/)
      assert.equal(sent, 0)
      console.log(
        'OK shared files, memory, changed input blocked without dispatch and explicit re-preview',
      )
    }
    await button(page, '确认并运行').click()
    await panel.getByText('合作中').waitFor()
  }
  await run(true)
  await panel.getByTitle('暂停派发').click()
  await panel.locator('.pill.paused').filter({ hasText: '已暂停' }).waitFor()
  await panel.getByTitle('折叠').click()
  await panel.waitForSelector('.mini')
  await panel.getByTitle('紧急停止').click()
  await page.locator('.pill.stopped').waitFor()
  assert.equal(existsSync(join(root, 'readme.md')), false)
  await check('always-on-top, zoom, pause, collapse and emergency stop')
  await panel.getByTitle('展开').click()
  await button(page, '复用任务').click()
  await run()
  await panel.getByTitle('暂停派发').click()
  await page.locator('.pill.paused').waitFor()
  await button(page, '恢复').click()
  await page.locator('.pill.approval').waitFor({ timeout: 15000 })
  await page.waitForSelector('pre .added')
  await snap(page, 'review-smoke')
  assert.equal(existsSync(join(root, 'readme.md')), false)
  const limited = await panel.evaluate(() => window.omni.state())
  assert.equal(limited.history.length + limited.projects.length + limited.profiles.length, 0)
  assert.equal(limited.run.changes.length, 0)
  assert.equal(limited.run.spec.localOnly, true)
  assert.equal(limited.run.spec.assignments, undefined)
  assert.equal(limited.run.authorizedModels, undefined)
  assert.ok(!JSON.stringify(limited).includes('记忆持久化'))
  await assert.rejects(
    panel.evaluate(async (runId) => window.omni.act('approve', { runId, accept: true }), limited.run.id),
    /监视器无此权限/,
  )
  assert.equal(existsSync(join(root, 'readme.md')), false)
  await assert.rejects(
    panel.evaluate((runId) => window.omni.act('checkDisk', runId), limited.run.id),
    /监视器无此权限/,
  )
  for (const op of ['previewReport', 'saveReport', 'saveAnswer', 'taskPreview', 'showReports']) {
    await assert.rejects(
      panel.evaluate((type) => window.omni.act(type), op),
      /监视器无此权限/,
    )
  }
  await check('limited monitor payload, denied monitor approval and review before write')
  await button(page, '深色模式').click()
  await page.locator('.desktop.dark').waitFor()
  await app.close()
  app = null
  const restart = await launch(profile)
  app = restart.app
  const p = restart.page
  p.setDefaultTimeout(7000)
  await p.locator('.pill.approval').waitFor()
  await p.locator('.desktop.dark').waitFor()
  await p.screenshot({ path: '.cache/layout-dark-approval.png', scale: 'css' })
  await button(p, '浅色模式').click()
  await button(p, '任务分工').click()
  await p.locator('.job').first().waitFor()
  assert.equal(await p.locator('.job').count(), 1)
  assert.match(await p.locator('.job').innerText(), /独立任务/)
  await button(p, '查看交接').click()
  assert.equal(await p.getByLabel('按子任务筛选').inputValue(), 'a')
  await p.getByLabel('显示路由和调用回执').check()
  await p.locator('.event.usage').waitFor()
  assert.ok((await p.locator('.event').allInnerTexts()).every((t) => t.includes('a')))
  await button(p, '文件变更 1').click()
  console.log('OK real assignment metadata, per-job handoff and receipt filters')
  const path = join(root, 'readme.md')
  await writeFile(path, 'unexpected local file', { flag: 'wx' })
  await button(p, '批准写入').click()
  await p.getByText('已有同名文件').waitFor()
  assert.equal(await p.locator('dialog[open]').count(), 0)
  assert.equal(await readFile(path, 'utf8'), 'unexpected local file')
  await unlink(path)
  await button(p, '重新核对').click()
  await p.getByText('1 个文件可写入').waitFor()
  await button(p, '批准写入').click()
  await button(p, '确认写入').waitFor()
  await writeFile(path, 'late edit', { flag: 'wx' })
  await button(p, '确认写入').click()
  await p.getByText('已有同名文件').waitFor()
  assert.equal(await readFile(path, 'utf8'), 'late edit')
  await unlink(path)
  await button(p, '批准写入').click()
  await button(p, '确认写入').click()
  await p.locator('.pill.done').waitFor()
  assert.equal(await readFile(join(root, 'readme.md'), 'utf8'), 'reviewed')
  const after = await p.evaluate(() => window.omni.state())
  assert.equal(after.run.delivery.source, 'approval')
  await p.getByText('已写入并核对 1 个文件').waitFor()
  await button(p, '核对现状').click()
  await p.getByText('1 个文件与审核稿一致').waitFor()
  await writeFile(path, 'later content')
  await button(p, '核对现状').click()
  await p.getByText('内容已变化').waitFor()
  assert.equal(await readFile(path, 'utf8'), 'later content')
  assert.ok(!(await p.locator('.receipt').innerText()).includes('later content'))
  await unlink(path)
  await button(p, '核对现状').click()
  await p.getByText('文件缺失').waitFor()
  await writeFile(path, 'reviewed')
  await button(p, '核对现状').click()
  await p.getByText('1 个文件与审核稿一致').waitFor()
  console.log(
    'OK disk conflicts before and during approval, verification after delivery, local edits and missing files',
  )
  assert.equal(after.projects[0].memory, '记忆持久化')
  assert.equal(after.roles.length, 8)
  assert.equal(after.history.length, 2)
  assert.equal(after.run.spec.assignments[0].model, reviewerId)
  assert.equal(after.run.events.findLast((e) => e.charge).charge.modelId, reviewerId)
  assert.equal(after.roles.find((r) => r.id === 'reviewer').pin, null)
  console.log('OK task-only model selection survives retry without modifying global roles')
  assert.equal(after.keys.length, 0)
  console.log('OK restart restores pending approval, writes exact file, retains memory and roles')
  const checkLayout = async (name, width, height = 730) => {
    await p.setViewportSize({ width, height })
    await p.evaluate(() => document.fonts.ready)
    const tooWide = await p.evaluate(() =>
      Array.from(
        document.querySelectorAll(
          'main,.runpage,.work,.runbody,.receipt,.callstats,.call-grid,.callinfo,dialog,.modalbody,.report-preview',
        ),
      )
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 2)
        .map((el) => [el.className, el.clientWidth, el.scrollWidth]),
    )
    await p.screenshot({
      path: '.cache/' + name + '-' + width + '.png',
      scale: 'css',
      animations: 'disabled',
    })
    assert.deepEqual(tooWide, [], name + ' at ' + width)
  }
  assert.equal(await p.locator('.toast').count(), 0, 'resolved conflict must not show a stale error')
  await button(p, '查看完整目标').click()
  assert.equal(await p.locator('.full-goal').textContent(), testGoal)
  await button(p, '完成').click()
  await p.getByText('查看写入清单').click()
  assert.match(await p.locator('.disk-file').innerText(), /8 字节/)
  await checkLayout('delivered', 1280, 800)
  await checkLayout('delivered', 320)
  await button(p, '用量').click()
  assert.equal(await p.locator('.callitem').count(), 3)
  await p.locator('.callitem summary').nth(1).click()
  assert.match(await p.locator('.callitem[open]').innerText(), /需求 L1/)
  await checkLayout('calls', 320)
  await checkLayout('calls', 960)
  await checkLayout('calls', 1280, 800)
  console.log('OK dispatch timeline, per-request route and 320–1280px result views')
  {
    await button(p, '导出报告').click()
    const report = p.getByLabel('报告预览')
    await p.waitForFunction(() =>
      document.querySelector('.report-preview')?.textContent.includes('调用明细'),
    )
    const summary = await report.textContent()
    assert.match(summary, /输入 21/)
    assert.doesNotMatch(summary, /文件测试|readme.md|reviewed|check|记忆持久化|集成验收|fixture/)
    assert.ok(!existsSync(join(profile, 'reports')))
    await checkLayout('report', 320)
    await checkLayout('report', 1280, 800)
    await p.getByRole('checkbox', { name: '任务目标' }).check()
    await p.getByRole('checkbox', { name: '审核答复' }).check()
    await p.getByRole('checkbox', { name: '文件名' }).check()
    await p.waitForFunction(() =>
      document.querySelector('.report-preview')?.textContent.includes('readme.md'),
    )
    const opted = await report.textContent()
    assert.match(opted, /文件测试/)
    assert.match(opted, /check/)
    assert.doesNotMatch(opted, /reviewed|记忆持久化|集成验收|fixture/)
    await button(p, '仅统计').click()
    await p.waitForFunction(
      (text) => document.querySelector('.report-preview')?.textContent === text,
      summary,
    )
    const scope = { goal: false, result: false, messages: false, paths: false, models: false }
    await assert.rejects(
      p.evaluate(
        ({ runId, scope }) => window.omni.act('saveReport', { runId, scope, digest: '0'.repeat(64) }),
        { runId: after.run.id, scope },
      ),
      /重新预览/,
    )
    await assert.rejects(
      p.evaluate(({ runId, scope }) => window.omni.act('saveReport', { runId, scope, path: 'other' }), {
        runId: after.run.id,
        scope,
      }),
      /检查输入/,
    )
    await button(p, '保存 TXT').click()
    await p.getByText('已保存并核对').waitFor()
    const name = await p.locator('.report-actions small').innerText()
    assert.match(name, /^OmniTeam-[0-9-]+[a-f0-9]{8}\.txt$/)
    assert.equal(await readFile(join(profile, 'reports', name), 'utf8'), summary)
    assert.equal(existsSync(join(root, name)), false)
    await button(p, '关闭').click()
    console.log(
      'OK optional fields, limited monitor, rejected forged save, exact local report outside project',
    )
  }
  await p.keyboard.press('Control+k')
  const search = p.getByRole('searchbox')
  await search.fill('check')
  await button(p, '已完成').click()
  await p.locator('.task-browser .task-entry').first().waitFor()
  assert.equal(await p.locator('.task-browser .task-entry').count(), 1)
  await search.press('Enter')
  await p.locator('.task-browser').waitFor({ state: 'detached' })
  assert.equal(await p.locator('dialog[open]').count(), 0)
  const added = await p.evaluate(async () => {
    const s = await window.omni.state()
    const id = crypto.randomUUID()
    await window.omni.act('model', { profile: { ...s.profiles[0], id, model: 'new-after-task' } })
    return id
  })
  await waitState(p, (s) => s.status[added] === '本地模型可用')
  await button(p, '继续协作').click()
  await p.locator('.reference button').first().click()
  assert.equal(await p.locator('.excerpt').innerText(), 'check')
  await button(p, '保留').click()
  await button(p, '调整本轮团队').click()
  await button(p, '指定范围').click()
  const roles = p.locator('.rolechoices input:checked')
  const total = await roles.count()
  assert.ok(total >= 5)
  await roles.last().uncheck()
  await button(p, '确定 · ' + (total - 1)).click()
  await p.getByLabel('任务目标').fill('继续测试')
  await button(p, '启动团队').click()
  const scope = await p.locator('.task-panel').innerText()
  assert.match(scope, /共享 0 个文件/)
  assert.match(scope, /只读/)
  assert.ok(
    !(await p.locator('.modelline').filter({ hasText: 'new-after-task' }).locator('input').isChecked()),
  )
  assert.equal(await p.locator('.modelline input:checked').count(), 2)
  assert.match(scope, /候选成员/)
  assert.ok(!scope.includes('及项目记忆'))
  assert.ok(!scope.includes('记忆持久化'))
  assert.match(scope, /不使用付费 API/)
  assert.ok(await p.getByLabel('仅限本地', { exact: false }).isChecked())
  await button(p, '关闭').click()
  await button(p, '移除上轮引用').click()
  assert.equal(await p.locator('.reference').count(), 0)
  const payload = {
    spec: { ...after.run.spec, reference: { runId: after.run.id, text: 'changed' } },
    project: after.projectId,
    models: [after.profiles[0].id],
    consent: false,
  }
  await assert.rejects(
    p.evaluate((x) => window.omni.act('start', x), payload),
    /交付结果已不可用/,
  )
  const unconfirmed = { ...payload, spec: after.run.spec }
  await assert.rejects(
    p.evaluate((x) => window.omni.act('start', x), unconfirmed),
    /请先预览/,
  )
  await assert.rejects(
    p.evaluate((x) => window.omni.act('start', x), { ...unconfirmed, sharedDigest: '0'.repeat(64) }),
    /共享内容已变化/,
  )
  console.log(
    'OK search, scoped follow-up, one-run role pool, missing digest and tampered reference rejection',
  )
} finally {
  if (app) await app.close().catch(() => {})
  mock.closeAllConnections()
  mock.close()
}
