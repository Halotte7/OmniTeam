import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { nativeWindow } from './native-window.mjs'
import { button, waitState } from './window.mjs'

// Only synthetic keys, never query a real account. --public downloads public price lists.
const dir = process.env.OMNI_VERIFY_DIR
const remote = process.argv.includes('--public')
const fake = 'fixture-not-a-credential-' + crypto.randomUUID()
const calls = []
const fixture = createServer((req, res) => {
  calls.push(req.url)
  res.end(JSON.stringify({ models: [{ name: 'qwen3:8b' }, { name: 'qwen-cloud' }] }))
}).listen(0, '127.0.0.1')
await once(fixture, 'listening')
let app
try {
  const session = await nativeWindow(undefined, dir, !!dir)
  app = session.app
  const { page } = session
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => button(page, name)
  const click = (name) => btn(name).click()
  const field = (name) => page.getByLabel(name, { exact: true })
  const model = field('模型 ID'),
    provider = field('服务商'),
    key = field('API Key')
  const rate = page.locator('.rate-card')
  const select = (name) => page.getByRole('option', { name, exact: true }).click()
  const state = () => page.evaluate(() => window.omni.state())
  const act = (t, v) => page.evaluate(([t, v]) => window.omni.act(t, v), [t, v])
  const checkLayout = async (width = 1180, height = 740) => {
    await page.setViewportSize({ width, height })
    await page.evaluate(() => document.fonts.ready)
    const excess = await page.evaluate(() =>
      Math.max(
        ...[
          'body',
          'main',
          '.connection-editor',
          '.connection-body',
          '.channel-form',
          '.model-results',
          '.task-panel',
        ].flatMap((selector) =>
          [...document.querySelectorAll(selector)].map((n) => n.scrollWidth - n.clientWidth),
        ),
      ),
    )
    assert.ok(excess <= 2, 'overflow at ' + width + 'px: ' + excess)
  }
  const enter = async (name, text) => {
    const input = field(name)
    await input.fill('')
    await input.pressSequentially(text, { delay: 18 })
    assert.equal(await input.inputValue(), text)
  }
  const initial = await state()
  assert.equal(initial.history.length, 0)
  assert.equal(initial.profiles.length, 1)
  assert.equal(initial.profiles[0].provider, 'codex')
  await click('模型连接')
  await click('添加模型')
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await checkLayout()
  await model.fill('通义千问')
  await page.getByRole('listbox').waitFor()
  assert.ok(!/格式错误|不能包含空格/.test(await page.locator('.connection-editor').innerText()))
  await checkLayout(320, 650)
  await model.fill('deep seek')
  await model.press('ArrowDown')
  await model.press('Enter')
  assert.equal(await provider.inputValue(), 'deepseek')
  assert.equal(await model.inputValue(), 'deepseek-flash')
  assert.match(await rate.innerText(), /\$0\.3/)
  await key.fill(fake)
  await field('缺价时自动查 Models.dev').uncheck()
  await waitState(page, (s) => s.autoPrices === false)
  await model.fill('gpt-4o-mini')
  assert.equal(await page.getByRole('listbox').count(), 0)
  await provider.selectOption('openai')
  assert.equal(await key.inputValue(), '')
  assert.equal(await field('缺价时自动查 Models.dev').isChecked(), false)
  await checkLayout()
  await model.fill('4o mini')
  await select('gpt-4o-mini')
  assert.match(await rate.innerText(), /已自动匹配/)
  assert.match(await rate.innerText(), /\$0\.15[\s\S]*\$0\.6/)
  assert.equal(await page.locator('.custom-price').count(), 0)
  await key.fill(fake)
  await click('保存连接')
  const row = (name) => page.locator('.modelrow').filter({ hasText: name })
  await row('gpt-4o-mini').waitFor()
  const openai = (await state()).profiles.find((p) => p.provider === 'openai')
  assert.deepEqual([openai.input, openai.output, openai.pricing.source], [0.15, 0.6, 'official'])
  assert.ok(!JSON.stringify(await state()).includes(fake))
  await row('gpt-4o-mini').getByRole('button', { name: '编辑' }).click()
  assert.equal(await key.inputValue(), '')
  await click('自定义单价')
  await enter('输入单价', '0.')
  assert.ok(await btn('保存连接').isDisabled())
  await field('输入单价').pressSequentially('035', { delay: 18 })
  assert.equal(await field('输入单价').inputValue(), '0.035')
  for (const bad of ['', '-1', '0', '1e3', '2.1.1']) {
    await field('输出单价').fill(bad)
    assert.ok(await btn('保存连接').isDisabled())
  }
  await enter('输出单价', '.0095')
  await checkLayout(360, 640)
  await click('保存连接')
  await row('gpt-4o-mini').waitFor()
  const saved = (await state()).profiles.find((p) => p.provider === 'openai')
  assert.deepEqual([saved.input, saved.output, saved.pricing], [0.035, 0.0095, undefined])
  await row('gpt-4o-mini')
    .getByRole('button', { name: /核对价格/ })
    .click()
  assert.match(await rate.innerText(), /\$0\.035[\s\S]*\$0\.0095/)
  await page.getByRole('button', { name: /应用目录价/ }).click()
  assert.match(await rate.innerText(), /已自动匹配/)
  await page.getByRole('button', { name: /恢复原价/ }).click()
  assert.match(await rate.innerText(), /\$0\.035[\s\S]*\$0\.0095/)
  await page.getByRole('button', { name: /应用目录价/ }).click()
  await click('取消')
  assert.equal((await state()).profiles.find((p) => p.id === saved.id).input, 0.035)
  await checkLayout()
  await click('添加模型')
  await page.locator('.destination select').nth(1).selectOption(saved.id)
  assert.equal(await key.count(), 0)
  await model.fill('gpt-4.1-nano')
  await select('gpt-4.1-nano')
  await click('保存连接')
  await row('gpt-4.1-nano').waitFor()
  const copy = (await state()).profiles.find((p) => p.model === 'gpt-4.1-nano')
  assert.ok(copy && (await state()).keys.includes(copy.id))
  await act('remove', copy.id)
  await assert.rejects(
    act('model', {
      profile: { ...saved, id: crypto.randomUUID(), provider: 'deepseek', model: 'deepseek-flash' },
      reuse: saved.id,
    }),
    /重新输入/,
  )
  await assert.rejects(act('accountModels', { provider: 'deepseek', source: saved.id }), /重新输入/)
  await click('添加模型')
  await field('缺价时自动查 Models.dev').uncheck()
  await model.fill('private-fixture')
  await key.fill(fake)
  await click('保存待定价连接')
  await row('private-fixture').waitFor()
  const pending = (await state()).profiles.find((p) => p.model === 'private-fixture')
  assert.equal(pending.input, null)
  await waitState(page, (s) => s.status[pending.id]?.includes('暂不参与任务'))
  console.log(
    'OK native model search, provider switch, encrypted reuse, manual rates and pending prices',
  )
  await click('添加模型')
  await click('订阅')
  for (const plan of ['codex', 'claudePlan', 'kimiCode', 'zcode']) {
    await provider.selectOption(plan)
    assert.equal(
      await page
        .locator('.connection-editor')
        .locator('.task-budget,.rate-card,.custom-price,.model-picker,input[type=password]')
        .count(),
      0,
    )
    assert.doesNotMatch(await page.locator('.channel-form').innerText(), /单价|每百万|预算|API Key/)
  }
  await click('本地')
  await field('Ollama 本机端口').fill(String(fixture.address().port))
  await page.waitForFunction(
    () => document.querySelector('[role=combobox][aria-label="模型 ID"]')?.value === 'qwen3:8b',
  )
  assert.equal(await page.locator('.rate-card,input[type=password]').count(), 0)
  assert.deepEqual(calls, ['/api/tags'])
  if (remote) {
    await click('API')
    assert.equal(await field('缺价时自动查 Models.dev').isChecked(), false)
    await field('缺价时自动查 Models.dev').check()
    await waitState(page, (s) => s.autoPrices)
    await provider.selectOption('openrouter')
    const result = page.locator('.market-sync [role=status]')
    const loaded = async () => {
      await page.waitForFunction(
        () =>
          /已读取|未能读取|查询超时|目录没有/.test(
            document.querySelector('.market-sync [role=status]')?.innerText,
          ),
        undefined,
        { timeout: 24000 },
      )
      assert.match(await result.innerText(), /已读取/)
      console.log(await provider.inputValue(), await result.innerText())
    }
    await loaded()
    await model.fill('openai/gpt-4o-mini')
    await select('openai/gpt-4o-mini')
    assert.match(await rate.innerText(), /OpenRouter/)
    assert.equal(await key.inputValue(), '')
    await provider.selectOption('qwen')
    await model.fill('unlisted-fixture')
    await loaded()
    assert.equal(await key.inputValue(), '')
  }
  await click('取消')
  await act('remove', initial.profiles[0].id)
  await click('返回工作台')
  await field('任务目标').fill('只预览授权，不提交')
  await field('本轮 API 预算（美元）').waitFor()
  assert.ok(await btn('启动团队').isDisabled())
  await enter('本轮 API 预算（美元）', '0.035')
  await field('任务目标').press('Control+Enter')
  await btn('确认并运行').waitFor()
  assert.equal(await page.locator('dialog[open]').count(), 0)
  const scope = await page.locator('.task-panel').innerText()
  assert.match(scope, /API 预算 \$0\.035/)
  assert.doesNotMatch(scope, /private-fixture/)
  await checkLayout(320, 650)
  await page.keyboard.press('Escape')
  await click('$0.1')
  assert.equal(await field('本轮 API 预算（美元）').inputValue(), '0.1')
  await checkLayout()
  await click('新任务')
  await click('恢复上一份草稿')
  assert.equal(await field('本轮 API 预算（美元）').inputValue(), '')
  const goal = field('任务目标')
  const content = await goal.inputValue()
  await page.locator('.model-pick').click()
  await click('添加模型')
  await field('模型 ID').waitFor()
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), '模型 ID')
  await model.fill('gpt-4.1-nano')
  await select('gpt-4.1-nano')
  await key.fill(fake)
  await click('保存连接')
  await goal.waitFor()
  assert.equal(await goal.inputValue(), content)
  assert.equal(await field('本轮 API 预算（美元）').inputValue(), '')
  assert.equal(await page.locator('.connection-editor').count(), 0)
  assert.ok((await state()).profiles.some((p) => p.model === 'gpt-4.1-nano'))
  assert.equal((await state()).history.length, 0)
  assert.deepEqual(errors, [])
  console.log(
    'OK subscription and local isolation, single-model detection, API budget and explicit review, no inference',
  )
} finally {
  await app?.close()
  fixture.close()
}
