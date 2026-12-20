// Opt-in Windows acceptance run. Uses a public example in an empty test
// profile, no production inputs or API budget. The roster is never preselected.
import assert from 'node:assert/strict'
import { evidence } from './evidence.mjs'
import { join, resolve } from 'node:path'
import { readFile, writeFile, readdir, mkdtemp, mkdir } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { nativeWindow } from './native-window.mjs'
import { waitState } from './window.mjs'
import { createHash, randomUUID } from 'node:crypto'

if (!process.argv.includes('--confirm-subscription'))
  throw Error('Requires --confirm-subscription. Real Codex requests consume subscription allowance.')
const localModel = process.argv.find((s) => s.startsWith('--local='))?.slice(8)
const port = Number(process.env.OMNI_OLLAMA_PORT || 11434)
const dir = resolve(
  process.env.OMNI_VERIFY_DIR || join(process.env.LOCALAPPDATA, 'Programs', 'OmniTeam'),
)
const implicit = process.argv.includes('--implicit')
const goal = implicit
  ? '给社区能源站写一份不超过 100 字的 PV 计费公示，只交付 meter.txt。原始电表读数是 1875 Wh，旧汇总写成 1875 kWh。草稿先把电量四舍五入，再计算金额，和计费规则有冲突。请核清分歧，写明展示电量、单价、金额与依据。'
  : '为社区能源站写一份不超过 100 字的 PV 计费公示，只交付 meter.txt。原始电表是 1875 Wh，旧汇总误标为 1875 kWh。草稿认为应先将电量四舍五入再计费，和计费规则冲突。由一位撰稿人统筹。定稿前按问题性质向合适的同事核实有争议的口径，先核对单位换算，再依据核实后的原始数值确认计费与公示舍入方式。公示写出展示电量、单价、金额和简短依据。'
const notes = [
  { kind: 'rule', text: '公示使用中文，电量统一显示为 kWh，电量和金额均四舍五入显示两位小数。' },
  { kind: 'term', text: 'PV = 光伏' },
  { kind: 'decision', text: '光伏电价为每千瓦时 1.20 元，按未舍入的原始电量计费。' },
  { kind: 'fact', text: '本周五关闭地下车库。' },
  { kind: 'fact', text: 'PV 设备采购日期仅供内部查询。', manual: true },
]
await mkdir('.cache', { recursive: true })
const output = await mkdtemp(resolve('.cache/real-team-'))
console.log('Evidence', output)
const { app, page, profile } = await nativeWindow(undefined, dir, true)
const act = (op, data) => page.evaluate(([op, data]) => window.omni.act(op, data), [op, data])
const state = () => page.evaluate(() => window.omni.state())
const button = (name) => page.getByRole('button', { name, exact: true })
const shot = async (name, p = page) =>
  p.screenshot({ path: join(output, name + '.png'), scale: 'css', omitBackground: p !== page })
try {
  await page.setViewportSize({ width: 1320, height: 860 })
  page.setDefaultTimeout(20000)
  const s = await waitState(page, (s) => s.status[s.profiles[0].id])
  const root = s.projects[0].root
  assert.equal(root, join(profile, 'projects', '我的工作区'))
  assert.equal(s.history.length + s.keys.length, 0)
  assert.equal(s.profiles.length, 1)
  const codex = s.profiles[0]
  assert.equal(s.status[codex.id], 'ChatGPT 已登录')
  if (localModel) {
    const local = {
      ...codex,
      id: randomUUID(),
      provider: 'ollama',
      skills: ['analysis'],
      model: localModel,
      localPort: port,
      localThreads: 4,
    }
    // The smaller local model can take routine analysis. Keep the subscription
    // available as a fallback for hard jobs or unusable responses.
    await act('model', { profile: { ...codex, tier: 3 } })
    await act('model', { profile: local })
    await waitState(
      page,
      (s) => s.status[local.id] === '本地模型可用' && s.status[codex.id] === 'ChatGPT 已登录',
    )
  }
  for (const [version, row] of notes.entries())
    await act('memory', { project: s.projectId, version, edit: { action: 'create', ...row } })
  await act('widget')
  const panel = await app.waitForEvent('window')
  panel.setDefaultTimeout(15000)
  const dialog = page.getByRole('dialog')
  await page.getByLabel('任务目标').fill(goal)
  await button('记忆 3 / 5').click()
  await shot('recall')
  await button('使用 3 条记忆').click()
  await shot('workspace')
  await button('启动团队').click()
  await dialog.locator('.shared-content summary').click()
  const preview = await dialog.innerText()
  assert.match(preview, /光伏电价/)
  assert.match(preview, /本机核验 · meter\.txt 最多 100 个非空白字符/)
  assert.doesNotMatch(preview, /采购日期|地下车库/)
  assert.match(preview, /不使用付费 API/)
  await shot('scope')
  await button('确认并运行').click()
  const start = Date.now()
  let prev = -1,
    seen = -1
  let result
  while (Date.now() - start < 1200000) {
    const { run: r, busy } = await state()
    if (r) {
      assert.equal(r.spec.budget, 0)
      assert.equal(r.spec.consultation, undefined)
      assert.equal(r.spec.workers, undefined)
      assert.equal(r.spec.assignments, undefined)
      const visits = r.events.filter((e) => e.exchange)
      if (prev !== r.calls || seen !== visits.length || !busy) {
        const latest = visits.at(-1)
        console.log(
          Math.round((Date.now() - start) / 1000) + 's',
          r.stage,
          r.calls,
          latest ? [latest.exchange, latest.from, latest.to, latest.round ?? ''].join(' ') : '',
        )
        await writeFile(
          join(output, 'trace.json'),
          JSON.stringify(
            {
              scenario: implicit ? 'goal-only' : 'cross-checks',
              stage: r.stage,
              goal: r.spec.goal,
              calls: r.calls,
              events: r.events.map(
                ({
                  from,
                  to,
                  text,
                  kind,
                  exchange,
                  round,
                  revision,
                  unavailable,
                  replyTo,
                  sourceCall,
                  job,
                  route,
                  charge,
                  at,
                }) => ({
                  at,
                  kind,
                  from,
                  to,
                  text,
                  exchange,
                  round,
                  revision,
                  unavailable,
                  replyTo,
                  sourceCall,
                  job,
                  via: route && {
                    family: route.family,
                    sequence: route.sequence,
                    activity: route.activity,
                    model: route.model,
                  },
                  receipt: charge && {
                    billing: charge.billing,
                    sequence: charge.sequence,
                    ms: charge.ms,
                    ok: charge.ok,
                    input: charge.input,
                    output: charge.output,
                  },
                }),
              ),
              changes: r.changes.map(({ path, content }) => ({ path, content })),
              result: r.result,
            },
            null,
            2,
          ),
        )
        const tag = r.calls + '-' + visits.length
        if (r.calls) {
          await shot('widget-' + tag, panel)
          await shot('team-' + tag)
        }
        prev = r.calls
        seen = visits.length
      }
      if (!busy) {
        result = r
        break
      }
    }
    await delay(350)
  }
  assert.equal(result?.stage, 'approval', result?.error)
  assert.equal(result.reserved, 0)
  assert.deepEqual(await readdir(root), [])
  const questions = result.events.filter((e) => e.exchange === 'question')
  let answered = 0
  for (const q of questions) {
    const a = result.events.find((e) => e.exchange === 'answer' && e.replyTo === q.sourceCall)
    const missed = result.events.find((e) => e.unavailable === q.to && e.replyTo === q.sourceCall)
    if (missed) {
      assert.equal(missed.kind, 'issue')
      assert.ok(!a)
    } else {
      assert.ok(a && a.from === q.to && a.to === q.from && q.job === a.job)
      answered++
    }
  }
  const receipts = result.events.flatMap((e) => (e.charge ? [e.charge] : []))
  assert.equal(receipts.length, result.calls)
  assert.ok(receipts.every((c) => c.billing !== 'api'))
  assert.equal(result.changes.length, 1)
  const [change] = result.changes
  assert.equal(change.path, 'meter.txt')
  assert.match(change.content, /1\.88/)
  assert.match(change.content, /1\.20/)
  assert.ok([...change.content.replace(/\s/g, '')].length <= 100)
  assert.match(change.content, /2\.25/)
  assert.doesNotMatch(change.content, /225\.00|2\.26/)
  assert.deepEqual(await readdir(root), [])
  await shot('approval')
  if (questions.length) {
    await panel.getByRole('button', { name: '交接', exact: true }).click()
    await panel.getByLabel('按任务查看交接').selectOption('@all')
    await shot('all', panel)
    await panel.getByLabel('按任务查看交接').selectOption(questions[0].job ?? '@review')
    await shot('trace', panel)
    await panel.getByRole('button', { name: /消息 / }).click()
    await shot('messages', panel)
  }
  await act('approve', { runId: result.id, accept: true })
  assert.equal(await readFile(join(root, change.path), 'utf8'), change.content)
  assert.equal((await state()).run.delivery.source, 'approval')
  await shot('delivery')
  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
  await writeFile(
    join(output, 'delivery.json'),
    JSON.stringify(
      {
        workerSHA256: sha(await readFile(join(dir, 'worker.cjs'))),
        uiSHA256: sha(await readFile(join(dir, 'ui/app.js'))),
        profile: 'Empty Windows acceptance profile',
        budget: result.spec.budget,
        mode: result.spec.mode,
        manualWorkers: false,
        manualPair: false,
        manualAssignments: false,
        asked: questions.length,
        answered,
        originalFileCount: 0,
        approval: (await state()).run.delivery,
        outputSHA256: sha(change.content),
        completedLocal: receipts.filter((c) => c.ok && c.billing === 'local').length,
        completedSubscription: receipts.filter((c) => c.ok && c.billing === 'subscription').length,
      },
      null,
      2,
    ) + '\n',
  )
  await writeFile(join(output, 'receipts.json'), JSON.stringify(evidence(output), null, 2) + '\n')
  console.log(
    'OK',
    JSON.stringify({
      implicit,
      calls: result.calls,
      asked: questions.length,
      answered,
      peers: questions.map((q) => q.to),
      codex: receipts.filter((c) => c.billing === 'subscription').length,
      local: receipts.filter((c) => c.billing === 'local').length,
      failedAttempts: receipts.filter((c) => !c.ok).length,
      seconds: Math.round((Date.now() - start) / 1000),
    }),
  )
} finally {
  await app.close()
}
