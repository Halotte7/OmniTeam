// Run the installed Windows application in an isolated app profile. The fixed
// example has no source documents or project memory and grants no API budget.
import { nativeWindow } from './native-window.mjs'
import { join, resolve } from 'node:path'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { button } from './window.mjs'

const model = process.argv[2]
if (!model || model.startsWith('-')) throw Error('Supply the name of an installed Ollama model')
const port = Number(process.env.OMNI_OLLAMA_PORT || 11434)
assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535)
const mixed = process.argv.includes('--confirm-subscription')
const extended = process.argv.includes('--extended')
if (!mixed && !process.argv.includes('--local-only'))
  throw Error('Specify --local-only or --confirm-subscription')
if (mixed && process.argv.includes('--local-only')) throw Error('Choose only one mode')
const dir = resolve(
  process.env.OMNI_VERIFY_DIR || join(process.env.LOCALAPPDATA, 'Programs', 'OmniTeam'),
)
const { app, page, profile } = await nativeWindow(undefined, dir, true)
const state = () => page.evaluate(() => window.omni.state())
const click = (name) => button(page, name).click()
const snap = async (name) =>
  page.screenshot({
    path: resolve('.cache', (mixed ? 'mixed-' : 'local-') + name + '.png'),
    animations: 'disabled',
    scale: 'css',
  })
try {
  page.setDefaultTimeout(13000)
  await page.setViewportSize({ width: 1280, height: 820 })
  const initial = await state()
  assert.equal(initial.history.length + initial.keys.length, 0)
  assert.deepEqual(
    initial.profiles.map((p) => p.provider),
    ['codex'],
  )
  const root = initial.projects[0].root
  assert.equal(root, join(profile, 'projects', '我的工作区'))
  assert.deepEqual(await readdir(root), [])
  assert.equal(initial.projects[0].memory, '')
  const codex = initial.profiles[0]
  if (mixed) await button(page, 'ChatGPT 已登录').waitFor()
  await click('模型连接')
  await click('添加模型')
  const dialog = page.getByRole('dialog')
  await dialog.locator('select').first().selectOption('ollama')
  await dialog.getByLabel('Ollama 本机端口').fill(String(port))
  await click('读取本地模型')
  await page.waitForFunction(
    (v) => Array.from(document.querySelectorAll('#local option')).some((e) => e.value === v),
    model,
  )
  await dialog.locator('input[list=local]').fill(model)
  await click('保存连接')
  await page.getByText('本地模型可用', { exact: true }).waitFor()
  const loaded = await state()
  const local = loaded.profiles.find((p) => p.provider === 'ollama')
  assert.equal(loaded.status[local.id], '本地模型可用')
  assert.equal(local.model, model)
  assert.equal(local.localPort ?? 11434, port)
  await click('工作台')
  await page
    .getByLabel('任务目标')
    .fill(
      'Assign a single Developer to create a UTF-8 plain text file greeting.txt containing only the following 14 characters, without quotes or punctuation. No other files. Exact content follows.\nHello OmniTeam',
    )
  await click('运行限制')
  await dialog.getByLabel('调用上限（含重试）').fill('6')
  if (extended) await dialog.getByLabel('单次模型调用超时').selectOption('10')
  await dialog.getByLabel('共享已保存的项目记忆').uncheck()
  await click('完成')
  await click('调整本轮团队')
  await click('指定范围')
  for (const row of await page.locator('.rolechoices label').all()) {
    const box = row.locator('input')
    if (!(await box.isDisabled())) await box.setChecked((await row.innerText()).includes('Developer'))
  }
  if (mixed) {
    await page.locator('.model-assignments summary').click()
    for (const [role, id] of [
      ['Team Leader', local.id],
      ['Developer', local.id],
      ['Reviewer', codex.id],
    ]) {
      await page.getByLabel(role + ' 本轮模型').selectOption(id)
    }
    await dialog.getByLabel('跨服务商独立审核').check()
    assert.match(await dialog.innerText(), /OpenAI 专职复核/)
    await snap('assignments')
  }
  await click('确定 · 1')
  await click('启动团队')
  if (!mixed) await dialog.getByLabel('仅限本地', { exact: false }).check()
  assert.match(await dialog.innerText(), /不使用付费 API/)
  assert.equal(await dialog.locator('.modelline input:checked').count(), mixed ? 2 : 1)
  if (mixed) assert.equal(await dialog.locator('.pin-summary .row').count(), 3)
  await click('确认并运行')
  await page.locator('.pill.approval,.pill.failed,.pill.stopped').waitFor({ timeout: 300000 })
  const task = (await state()).run
  const calls = task.events.filter((e) => e.charge)
  const summary = calls.map(({ from, charge: c }) => [from, c.billing, c.ok, c.input, c.output, c.ms])
  console.log('Receipt facts', JSON.stringify(summary))
  assert.equal(task.stage, 'approval', task.error)
  assert.equal(task.calls, calls.length)
  assert.equal(task.reserved, 0)
  assert.ok(
    calls.every((e) => e.charge.modelId === (mixed && e.from === 'reviewer' ? codex.id : local.id)),
  )
  assert.ok(
    calls.every((e) => e.charge.billing === (mixed && e.from === 'reviewer' ? 'subscription' : 'local')),
  )
  for (const role of ['leader', 'developer', 'reviewer'])
    assert.ok(calls.some((e) => e.from === role && e.charge.ok))
  assert.equal(task.spec.budget, 0)
  assert.equal(task.spec.timeoutMinutes ?? 4, extended ? 10 : 4)
  assert.equal(task.reviewerFamily, mixed ? 'OpenAI' : undefined)
  assert.ok(task.events.filter((e) => e.kind === 'message').every((e) => e.exchange && e.sourceCall))
  assert.ok(
    task.events
      .filter((e) => e.route)
      .every((e) => e.route.family === (mixed && e.to === 'reviewer' ? 'OpenAI' : 'Ollama 本地')),
  )
  await click('交接记录')
  assert.equal(
    await page.locator('.event.message').count(),
    task.events.filter((e) => e.kind === 'message').length,
  )
  await snap('exchange')
  await click('文件变更 1')
  assert.deepEqual(
    task.changes.map((f) => f.path),
    ['greeting.txt'],
  )
  assert.equal(task.changes[0].content, 'Hello OmniTeam')
  assert.deepEqual(await readdir(root), [])
  await click('批准写入')
  await click('确认写入')
  await page.locator('.pill.done').waitFor()
  await click('核对现状')
  await page.getByText('1 个文件与审核稿一致').waitFor()
  const actual = await readFile(join(root, 'greeting.txt'), 'utf8')
  assert.equal(actual, task.changes[0].content)
  await snap('delivery')
  await click('用量')
  assert.equal(await page.locator('.callitem').count(), calls.length)
  await page.locator('.callitem summary').last().click()
  await snap('usage')
  await click('导出报告')
  await dialog.getByText('保存 TXT').waitFor()
  await click('保存 TXT')
  await dialog.getByText('已保存并核对').waitFor()
  const name = await dialog.locator('.report-actions small').innerText()
  assert.match(name, /^OmniTeam-[\d-]+[a-f0-9]{8}\.txt$/)
  const report = await readFile(join(profile, 'reports', name), 'utf8')
  assert.equal(report, await page.getByLabel('报告预览').textContent())
  assert.doesNotMatch(report, /greeting.txt|Hello OmniTeam|Assign a single/)
  assert.match(report, /API 实际费用　未调用/)
  await snap('report')
  const evidence = {
    host: 'OmniTeam.exe',
    localModel: model,
    timeoutMinutes: task.spec.timeoutMinutes ?? 4,
    mode: mixed ? 'local and ChatGPT' : 'local only',
    checks: {
      plannedRolesRespected: true,
      independentReview: !!task.reviewerFamily,
      sourceCallsLinked: true,
      emptyBeforeApproval: true,
      exactApprovedBytes: true,
      reportMatchesPreview: true,
      goalAndFilenameExcluded: true,
    },
    calls: calls.map(({ from, charge: c }) => ({
      role: from,
      via: c.billing,
      ok: c.ok,
      input: c.input,
      output: c.output,
      ms: c.ms,
    })),
  }
  await writeFile(
    resolve('.cache', mixed ? 'mixed-receipts.json' : 'local-receipts.json'),
    JSON.stringify(evidence, null, 2) + '\n',
  )
  console.log(
    'OK',
    mixed ? 'local planning and drafting with a ChatGPT review' : 'fully local team',
    'verified delivery, private report and zero API calls',
  )
} finally {
  await app.close()
}
