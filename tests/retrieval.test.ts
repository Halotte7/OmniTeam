import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  defaults,
  defaultProfile,
  notesFor,
  type Project,
  type ProjectNote,
  type RequestSpec,
} from '../src/shared'
import { freezeMemory, maxRecall, rankMemory, recallMemory, recalledIds } from '../src/core/retrieval'
import { selectedMemory } from '../src/core/memory'
import { Engine, previewShared, type Setup } from '../src/core/engine'
import type { StoredRun } from '../src/core/checkpoint'

const item = (text: string, over: Partial<ProjectNote> = {}): ProjectNote => ({
  text,
  kind: 'fact',
  archived: false,
  id: randomUUID(),
  updated: 1,
  ...over,
})
function project(...notes: ProjectNote[]): Project {
  return { id: randomUUID(), name: '能源用量', memory: '南区项目', root: 'x', notes }
}
const task: RequestSpec = {
  goal: '核对PV的月度发电量',
  selected: [],
  mode: 'guided',
  parallel: 1,
  allowFiles: false,
  budget: 0,
  calls: 10,
  folder: '',
  useMemory: true,
  smartMemory: true,
  dialogueRounds: 3,
}

test('local selection finds Chinese compounds, mixed acronyms, explicit project aliases and paths', () => {
  const fact = item('光伏电站容量为 32 kW。')
  const term = item('PV = 光伏', { kind: 'term' })
  const flag = item('计量点只能使用本地时钟', { kind: 'rule' })
  const other = item('WiFi uses a guest router')
  const bound = item('Sensor values are in kWh.', { kind: 'decision' })
  const p = project(fact, term, flag, other, bound)
  const matches = recallMemory(p, task)
  assert.equal(matches.find((h) => h.id === fact.id)?.reason, 'PV → 光伏')
  assert.equal(matches.find((h) => h.id === flag.id)?.reason, '项目约束')
  assert.equal(notesFor(p, task).length, 4)
  assert.ok(!selectedMemory(p, task).includes('WiFi'))
  assert.deepEqual(
    notesFor(p, { ...task, selected: ['src/powerSensor.tsv'], goal: '整理数据' }).map((n) => n.id),
    ['brief', flag.id, bound.id],
  )
  assert.ok(selectedMemory(p, { ...task, goal: 'KWH换算' }).includes('Sensor'))
  assert.ok(selectedMemory(p, { ...task, goal: '光伏装机' }).includes('PV = 光伏'))
  assert.deepEqual(
    notesFor(p, { ...task, goal: '制作海报' }).map((n) => n.id),
    ['brief', flag.id],
  )
  assert.equal(selectedMemory(p, { ...task, useMemory: false }), '')
})

test('expansions are one hop, never sourced from archived, on-demand or other projects', () => {
  const aliases = [item('地源热泵（GSHP）', { kind: 'term' }), item('GSHP = 别名', { kind: 'term' })]
  const secret = item('别名只有此条')
  const manual = item('地源热泵设置', { kind: 'rule', manual: true })
  const direct = item('GSHP 模式')
  const selected = selectedMemory(project(...aliases, secret, direct, manual), {
    ...task,
    goal: '地源热泵',
  })
  assert.match(selected, /GSHP 模式/)
  assert.doesNotMatch(selected, /设置|别名只有此条/)
  for (const scope of [{ archived: true }, { manual: true }]) {
    const p = project({ ...aliases[0], ...scope }, direct, manual)
    assert.equal(selectedMemory(p, { ...task, goal: '地源热泵' }), p.memory)
    assert.equal(selectedMemory(p, { useMemory: true, memoryIds: [manual.id] }), '【约束】地源热泵设置')
    assert.throws(() => selectedMemory(p, { ...task, memoryIds: [manual.id] }), /归档/)
  }
  assert.equal(selectedMemory(project(item('GSHP 模式')), { ...task, goal: '地源热泵' }), '南区项目')
})

test('ranking rewards coverage, exact tokens and date ties, with deterministic limits', () => {
  const pump = item('rated pump speed')
  const note = item('efficiency speed pump')
  const recent = item('pump speed rated', { updated: 3 })
  const unrelated = item('pumping history')
  const ranked = rankMemory([pump, note, recent, unrelated], 'pump efficiency speed')
  assert.deepEqual(
    ranked.map((h) => h.note.id),
    [note.id, recent.id, pump.id],
  )
  const notes = Array.from({ length: 60 }, (_, i) => item('inverter power ' + i, { updated: i }))
  const p = project(...notes)
  const spec = { ...task, goal: 'Inverter power' }
  const chosen = notesFor(p, spec)
  assert.equal(chosen.length, 1 + maxRecall)
  assert.equal(chosen.at(1)?.id, notes.at(-1)?.id)
  assert.deepEqual(chosen, notesFor({ ...p, notes: notes.toReversed() }, spec))
  for (const n of notes) n.text += ' ' + 'x'.repeat(1970)
  const text = selectedMemory(p, spec)
  assert.ok(text.length < 10000 && text.length > 8000)
  assert.ok(notesFor(p, spec).every((n) => text.includes(n.text)))
  assert.throws(
    () => selectedMemory(project(...notes.map((n) => ({ ...n, kind: 'rule' as const }))), spec),
    /10000/,
  )
})

test('preview freezes the exact consent set for a later restart and rejects replaced notes', async (t) => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'omni-memory-')))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const hit = item('PV 阵列朝南')
  const p = { ...project(hit, item('通知时间为 3 点')), root }
  const spec = { ...task, selected: ['inverter.md'] }
  writeFileSync(join(root, 'inverter.md'), '示例')
  const preview = previewShared(p, spec)
  const notes: string[] = []
  let snapshot: StoredRun | undefined
  const opt: Setup = {
    spec,
    project: p,
    stats: {},
    base: join(root, 'private'),
    profiles: [defaultProfile(randomUUID())],
    roles: defaults,
    git: false,
    expectedContext: preview.digest,
    save: (r) => {
      if (r.calls === 1 && r.journal?.steps.length) snapshot = structuredClone(r)
    },
    invoke: async (_p, prompt) => {
      const data = JSON.parse(prompt.split('\nPROJECT DATA:\n')[1].split('\n')[0])
      notes.push(data.projectMemory)
      assert.doesNotMatch(prompt, /通知时间|明天新增的记录|项目背景|命中理由/)
      const reply = prompt.includes('YOUR ASSIGNMENT:\nPlan')
        ? { strategy: 'verify', jobs: [{ id: 'a', role: 'analyst', task: 'check PV', level: 1 }] }
        : prompt.includes('Independently verify')
          ? { approved: true, feedback: 'ok', delivery: 'complete' }
          : { message: 'done' }
      return { text: JSON.stringify(reply) }
    },
  }
  const done = await new Engine(opt).start()
  assert.equal(done.stage, 'done', done.error)
  assert.deepEqual(done.spec, freezeMemory(p, spec))
  assert.deepEqual(done.spec.memoryIds, ['brief', hit.id])
  const saved = { ...snapshot!, stage: 'interrupted' as const }
  const changed = { ...p, notes: [item('PV 明天新增的记录'), ...p.notes!] }
  assert.throws(() => new Engine({ ...opt, project: changed }), /变化/)
  const restore = { ...opt, project: changed, saved, spec: saved.spec }
  const r = await new Engine(restore).start()
  assert.equal(r.stage, 'done', r.error)
  assert.deepEqual(notes, Array(5).fill(preview.memory))
  for (const patch of [
    { text: 'PV changed' },
    { archived: true },
    { manual: true },
    { id: randomUUID() },
  ]) {
    assert.throws(
      () => new Engine({ ...restore, project: { ...p, notes: [{ ...hit, ...patch }] } }),
      /变化|更改/,
    )
  }
  assert.throws(() => new Engine({ ...opt, project: { ...p, notes: [item(hit.text)] } }), /变化/)
})

test('recall does not attach notes from a shared connective such as 的原', () => {
  const p = project(item('关于客户的原有经办人'))
  const input = { ...task, goal: '调整公示的原始电量' }
  assert.deepEqual(
    notesFor(p, input).map((n) => n.id),
    ['brief'],
  )
})

test('recall explains actual Chinese phrases, keeps explicit aliases and splits acronym file names', () => {
  const rate = item('光伏电价为每千瓦时 1.20 元，按未舍入的原始电量计费。')
  const alias = item('PV = 光伏', { kind: 'term' })
  const result = rankMemory([rate, alias], 'PV 按未舍入的原始电量计费')[0]
  assert.equal(result.note, rate)
  assert.match(result.reason, /原始电量/)
  assert.match(result.reason, /PV → 光伏/)
  assert.doesNotMatch(result.reason, /(^| · )始电( · |$)/)
  const separated = rankMemory([item('原始电量')], '原始记录，始电时刻，电量')[0]
  assert.doesNotMatch(separated.reason, /原始电量/)
  const meter = rankMemory([item('原始电量')], '原始电表与展示电量')[0]
  assert.match(meter.reason, /原始 · 电量/)
  assert.equal(rankMemory([item('HTTP interface')], '', ['src/HTTPClient.ts']).length, 1)
})

test('a mixed project keeps unrelated and manual notes out of twelve realistic recall queries', () => {
  const corpus = [
    item('PV = 光伏', { kind: 'term' }),
    item('光伏电站的上网电价按每度 1.2 元结算。'),
    item('地源热泵（GSHP）', { kind: 'term' }),
    item('地源热泵系统仅在冬季开启。'),
    item('门禁卡片挂失后需前台补办。'),
    item('HTTP client retries use a bounded queue.'),
    item('inverter shutdown threshold is 60 degrees'),
    item('预约阅览室的读者请到一层服务台。'),
    item('阅读区周一闭馆，每周五延时至晚上九点。'),
    item('雨水回收罐容量为 12 立方米。'),
    item('屋顶花园养护安排在周日。'),
    item('车库临时封闭，不允许来访车辆进入。'),
    item('研究报告需要提供完整的分析内容。'),
    item('请为这个项目检查文件，完成设计方案。'),
    item('光伏电站的内部编号仅供管理员核对。', { manual: true }),
    item('GSHP 和 PV 曾被用于演示。', { archived: true }),
    item('Pressure sensors use a 3 second sampling period.'),
    item('Customer onboarding uses a separate training room.'),
    item('导出文件受归档周期约束。'),
    item('欢迎文案使用简短标题和浅色背景。'),
  ]
  const cases: [string, number[], string[]?][] = [
    ['PV 结算', [0, 1]],
    ['光伏电站', [0, 1]],
    ['GSHP', [2, 3]],
    ['地源热泵冬季开启条件', [2, 3]],
    ['补办门禁卡', [4]],
    ['检查文件', [5], ['src/HTTPClient.ts']],
    ['分析报告', [6], ['docs/inverter.yaml']],
    ['阅览室预约', [7]],
    ['雨水回收容量', [9]],
    ['车库是否封闭', [11]],
    ['Sensor sampling period', [16]],
    ['排练合唱节目', []],
  ]
  const p = project(...corpus)
  for (const [goal, expected, selected] of cases) {
    const matches = notesFor(p, { ...task, goal, selected })
      .filter((n) => n.id !== 'brief')
      .map((n) => corpus.findIndex((row) => row.id === n.id))
      .sort((a, b) => a - b)
    assert.deepEqual(matches, expected, goal)
  }
})

test('explicit equivalents are atomic in both directions and do not match unrelated fragments', () => {
  const term = item('PV = 太阳能电池', { kind: 'term' })
  const real = item('太阳能电池位于屋顶')
  const storage = item('储能电池容量 100 kWh')
  const english = item('QCM = Quality Control Manual', { kind: 'term' })
  const control = item('Control group records')
  const ref = item('Quality Control Manual stored in the archive')
  const letter = item('APV is the supplier')
  const p = project(term, real, storage, english, control, ref, letter)
  const matches = (goal: string, selected: string[] = []) =>
    notesFor(p, { ...task, goal, selected }).map((n) => n.text)
  assert.ok(matches('PV').includes(real.text))
  assert.ok(!matches('PV').includes(storage.text))
  assert.ok(!matches('PV').includes(letter.text))
  assert.ok(!matches('太阳能电池').includes(storage.text))
  assert.ok(!matches('储能电池').includes(term.text))
  assert.ok(matches('QCM').includes(ref.text))
  assert.equal(
    rankMemory([english, ref], 'QCM').find((row) => row.note === ref)?.reason,
    'QCM → Quality Control Manual',
  )
  assert.ok(!matches('QCM').includes(control.text))
  assert.ok(!matches('quality control manual').includes(control.text))
  assert.ok(!matches('quality', ['src/controlManual.txt']).includes(english.text))
  assert.ok(!matches('quality of control in a manual').includes(english.text))
  assert.equal(
    rankMemory([term, real, storage], 'PV').find((r) => r.note === real)?.reason,
    'PV → 太阳能电池',
  )
})
test('automatic selection respects numbered places, document editions and explicit comparisons', () => {
  const east = item('1号舱入场须登记。')
  const west = item('2号舱入场须预约。')
  const old = item('3号舱入场请走东门。')
  const draft = item('第 2 版的管道清单在附录。')
  const approved = item('第 3 版的管道清单为已批准稿。')
  const upper = item('R-302 occupancy is 12.')
  const lower = item('R-301 occupancy is 10.')
  const p = project(east, west, old, draft, approved, upper, lower)
  const matches = (goal: string, selected: string[] = []) =>
    notesFor(p, { ...task, goal, selected })
      .slice(1)
      .map((n) => n.id)
      .sort()
  assert.deepEqual(matches('２号舱入场要求'), [west.id])
  assert.deepEqual(matches('对比1号舱和2 号舱入场条件'), [east.id, west.id].sort())
  assert.deepEqual(matches('4号舱入场要求'), [])
  assert.deepEqual(matches('第3版管道清单'), [approved.id])
  assert.deepEqual(matches('R-301 occupancy'), [lower.id])
  assert.deepEqual(matches('整理数据', ['docs/R-302.md']), [upper.id])
  assert.ok(rankMemory([east, west], '2号舱入场').some((h) => h.note.id === east.id))
  assert.ok(
    selectedMemory(p, { ...task, goal: '2号舱', smartMemory: false, memoryIds: [east.id] }).includes(
      east.text,
    ),
  )
})
test('a shared incidental word and common prepositions stay out of the suggested context', () => {
  const good = item('阅览室的开放时间为九点至十点。')
  const wrong = item('展厅开放两小时。')
  const unrelated = item('Run a parity check on Tuesdays in UTC.')
  const p = project(good, wrong, unrelated)
  assert.deepEqual(
    notesFor(p, { ...task, goal: '查阅览室的开放时间' }).map((n) => n.id),
    ['brief', good.id],
  )
  assert.deepEqual(
    notesFor(p, { ...task, goal: 'Who is on duty in the lobby?' }).map((n) => n.id),
    ['brief'],
  )
  assert.equal(rankMemory([wrong], '开放')[0].note, wrong)
  const faq = item('交通费用 = 停车费', { kind: 'term' })
  const fee = item('停车费按小时结算。')
  assert.ok(selectedMemory(project(faq, fee), { ...task, goal: '核对交通费用' }).includes(fee.text))
})

test('cached terms follow in-place edits, privacy revocation, restored aliases and the active project', () => {
  const source = item('PV = 光伏', { kind: 'term' })
  const fact = item('光伏单价为 1.20 元')
  const p = project(source, fact)
  const check = (include: boolean) => {
    const ids = recalledIds(p, task)
    assert.equal(ids.includes(fact.id), include)
    assert.deepEqual(
      ids,
      recallMemory(structuredClone(p), task)
        .filter((h) => h.selected)
        .map((h) => h.id),
    )
    assert.deepEqual(
      ids,
      notesFor(p, task).map((h) => h.id),
    )
    assert.deepEqual(ids, freezeMemory(p, task).memoryIds)
  }
  check(true)
  // Same ID and timestamp, different text. Entry objects can be mutated by a caller.
  fact.text = '风速表更换于去年'
  check(false)
  fact.text = '光伏单价为 1.30 元'
  check(true)
  fact.manual = true
  check(false)
  fact.manual = false
  source.archived = true
  check(false)
  source.archived = false
  source.manual = true
  check(false)
  source.manual = false
  source.text = 'PV = 压力容器'
  check(false)
  source.text = 'PV = 光伏'
  check(true)
  assert.ok(!recalledIds(project(item('仓库封闭', { id: fact.id }), source), task).includes(fact.id))
  assert.equal(notesFor(p, { ...task, useMemory: false }).length, 0)
  assert.deepEqual(notesFor(p, { ...task, memoryIds: [] }), [])
})
test('ordered counter, consent and visible matches agree after ranking and capacity changes', () => {
  const entries = Array.from({ length: 60 }, (_, i) =>
    item('光伏成本 ' + i + '。' + '调整记录。'.repeat(380), { updated: i }),
  )
  const p = project(...entries)
  const spec = { ...task, goal: '光伏成本' }
  for (let i = 0; i < 12; i++) {
    const ids = recalledIds(p, spec)
    assert.deepEqual(
      ids,
      recallMemory(structuredClone(p), spec)
        .filter((h) => h.selected)
        .map((h) => h.id),
    )
    assert.deepEqual(ids, freezeMemory(p, spec).memoryIds)
    assert.ok(selectedMemory(p, spec).length <= 10000)
    assert.ok(ids.length <= maxRecall + 1)
    const first = entries.find((note) => note.id === ids[1])!
    assert.ok(first)
    first.archived = true
    p.memory = i % 2 ? '说明'.repeat(2000) : '背景'
  }
})
