import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { defaults, defaultProfile, requestSchema, type RequestSpec } from '../src/shared'
import { Engine, type Setup } from '../src/core/engine'
import { Store } from '../src/core/store'
import { recovery, type StoredRun } from '../src/core/checkpoint'
import { handoffs, openQuestions, reviewTrack, teamActivity } from '../src/core/activity'
import { callLog, ConnectionBlocked } from '../src/core/router'

const job = { id: 'a', role: 'developer', task: 'Implement tariff display', level: 2 }
const plan = { strategy: 'Check data before formatting', jobs: [job] }
const ask = (to: string, question: string) => ({
  message: 'Need an independent check',
  files: [],
  ask: { to, question },
})
const answer = (message: string) => ({ message, files: [] })
const ready = { message: 'Report in cents', files: [{ path: 'report.txt', content: '12.50' }] }
const review = { approved: true, feedback: 'units and proof checked', delivery: 'Ready' }
const chain = [
  plan,
  ask('analyst', 'Is 0.125 already in cents?'),
  ask('researcher', 'Which unit is in the source?'),
  answer('The contract says dollars'),
  answer('So the value is 12.5 cents'),
  ask('designer', 'How many decimal places?'),
  answer('Use 2 decimal places in the table'),
  ready,
  review,
]

function setup(t: TestContext, replies: unknown[], spec: Partial<RequestSpec> = {}) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'omni-round-')))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const input: string[] = []
  const snapshots: StoredRun[] = []
  const opt: Setup = {
    base: join(root, 'work'),
    project: { id: randomUUID(), name: 'tariffs', memory: 'Prices in USD', root },
    roles: defaults,
    profiles: [defaultProfile(randomUUID()), defaultProfile(randomUUID(), 'ollama')],
    spec: {
      goal: 'Format tariff',
      budget: 0,
      calls: 9,
      parallel: 3,
      selected: [],
      folder: '',
      mode: 'guided',
      useMemory: true,
      allowFiles: true,
      dialogueRounds: 3,
      independentReview: true,
      ...spec,
    },
    git: false,
    stats: {},
    save: (r) => {
      if (r.events.at(-1)?.charge?.ok && r.events.at(-1)?.charge?.sequence === snapshots.length + 1)
        snapshots.push(structuredClone(r))
    },
    invoke: async (_p, prompt) => {
      const out = replies[input.length]
      input.push(prompt)
      assert.ok(out, 'unexpected call')
      return { text: JSON.stringify(out), input: 50, output: 20 }
    },
  }
  return { opt, input, snapshots }
}
const data = (prompt: string) => JSON.parse(prompt.split('\nTEAM DATA:\n')[1].split('\n')[0])

test('workers select specialists, nested questions return to the requester and review includes actual evidence', async (t) => {
  const { opt, input } = setup(t, chain)
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval', r.error)
  assert.equal(r.calls, 9)
  assert.equal(r.reviewerFamily, 'OpenAI')
  assert.match(input[0], /Let the worker choose whom to consult/)
  assert.ok(
    data(input[1]).specialists.every((p: { id: string; duty: string }) => p.id !== 'reviewer' && p.duty),
  )
  assert.equal(data(input[2]).question, 'Is 0.125 already in cents?')
  assert.equal(data(input[3]).from, 'analyst')
  assert.equal(data(input[4]).discussion.at(-1).text, 'The contract says dollars')
  assert.equal(data(input[4]).question, 'Is 0.125 already in cents?')
  assert.equal(data(input[5]).discussion.at(-1).text, 'So the value is 12.5 cents')
  assert.equal(data(input[7]).discussion.length, 6)
  assert.match(input[7], /Conclude now/)
  assert.equal(data(input[8]).discussion.length, 6)
  assert.equal(data(input[8]).discussion[5].answer, 'Use 2 decimal places in the table')
  assert.deepEqual(
    r.events.filter((e) => e.round).map((e) => [e.from, e.to, e.round, e.sourceCall, e.replyTo]),
    [
      ['developer', 'analyst', 1, 2, undefined],
      ['analyst', 'researcher', 2, 3, 2],
      ['researcher', 'analyst', 2, 4, 3],
      ['analyst', 'developer', 1, 5, 2],
      ['developer', 'designer', 3, 6, 5],
      ['designer', 'developer', 3, 7, 6],
    ],
  )
  assert.equal(r.events.find((e) => e.exchange === 'handoff')?.replyTo, 7)
  assert.deepEqual(
    callLog(r).map((c) => c.route?.family),
    [...Array(8).fill('Ollama 本地'), 'OpenAI'],
  )
})

test('restart after every response keeps nested turns, call links and all prompts exactly once', async (t) => {
  const { opt, input, snapshots } = setup(t, chain)
  const final = await new Engine(opt).start()
  assert.equal(snapshots.length, chain.length)
  const dbPath = join(opt.project.root, 'save.sqlite')
  for (const state of snapshots) {
    let db = new Store(dbPath)
    db.saveRun(state)
    db.close()
    db = new Store(dbPath)
    const saved = db.run(state.id)!
    db.close()
    const remaining: string[] = []
    const r = await new Engine({
      ...opt,
      saved,
      save() {},
      invoke: async (_p, prompt) => {
        const out = chain[saved.calls + remaining.length]
        remaining.push(prompt)
        return { text: JSON.stringify(out) }
      },
    }).start()
    assert.equal(r.stage, 'approval', 'from call ' + state.calls + ' ' + r.error)
    assert.equal(r.calls, 9)
    assert.deepEqual(remaining, input.slice(state.calls))
    const links = (r: StoredRun) =>
      r.events.flatMap(({ from, to, text, exchange, round, sourceCall, replyTo }) =>
        exchange ? [{ from, to, text, exchange, round, sourceCall, replyTo }] : [],
      )
    assert.deepEqual(links(r), links(final))
    assert.deepEqual(r.changes, final.changes)
  }
})

test('parallel workers cannot spend each other’s handoff or review allocation', async (t) => {
  const { opt } = setup(t, [], { calls: 6 })
  const blocked = Promise.withResolvers<void>()
  const offers: string[] = []
  opt.invoke = async (_p, prompt) => {
    const row = data(prompt)
    let result: unknown
    if (row.team)
      result = { ...plan, jobs: [job, { ...job, id: 'b', role: 'analyst', task: 'Audit tariff' }] }
    else if (row.reports) result = review
    else if (row.question) result = answer('USD')
    else if (prompt.includes('You may finish directly')) {
      offers.push(row.owner)
      await blocked.promise
      result = ask('researcher', 'Original source?')
    } else {
      blocked.resolve()
      result = answer('Done in cents')
    }
    return { text: JSON.stringify(result) }
  }
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'done', r.error)
  assert.deepEqual(offers, ['developer'])
  assert.equal(r.calls, 6)
  assert.equal(r.jobs.filter((j) => j.state === 'done').length, 2)
  assert.equal(callLog(r).at(-1)?.role, 'reviewer')
})

test('no gratuitous turns for simple work, disabled discussion or an exact budget', async (t) => {
  for (const spec of [{ dialogueRounds: 0 }, { calls: 3 }, { calls: 4 }, { calls: 8 }]) {
    const { opt, input } = setup(t, [plan, ready, review], spec)
    const r = await new Engine(opt).start()
    assert.equal(r.stage, 'approval')
    assert.equal(r.calls, 3)
    assert.equal(input[1].includes('You may finish directly'), spec.calls === 8)
    assert.equal(data(input[2]).discussion, undefined)
    assert.ok(!r.events.some((e) => e.round))
  }
})

test('discussion guards reject self, unknown, unselected, reviewer, hidden file drafts and repeated rounds', async (t) => {
  for (const invalid of [
    ask('developer', 'self?'),
    ask('assistant', 'who?'),
    ask('researcher', 'outside?'),
    ask('reviewer', 'help?'),
    { ...ask('analyst', 'file?'), files: ready.files },
  ]) {
    const { opt } = setup(t, [plan, invalid, ready, review], { workers: ['developer', 'analyst'] })
    const r = await new Engine(opt).start()
    assert.equal(r.stage, 'approval', r.error)
    assert.equal(r.calls, 4)
    assert.ok(r.events.some((e) => e.kind === 'issue'))
    assert.ok(!r.events.some((e) => e.round))
  }
  const { opt, input } = setup(t, [
    plan,
    ask('analyst', 'Units?'),
    answer('USD'),
    ask('analyst', 'ＵＮＩＴＳ！'),
    ready,
    review,
  ])
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval')
  assert.match(input[4], /重复已有问题/)
  assert.equal(r.events.filter((e) => e.round).length, 2)
  assert.equal(requestSchema.safeParse({ ...opt.spec, dialogueRounds: 5 }).success, false)
})

test('a respondent may check with the owner, but cannot deliver a file or overrun the thread limit', async (t) => {
  const { opt, input } = setup(
    t,
    [
      plan,
      ask('analyst', 'Precision?'),
      ask('developer', 'What field?'),
      ready,
      answer('Unit cost'),
      ask('leader', 'More?'),
      answer('2 decimals'),
      ready,
      review,
    ],
    { calls: 12, dialogueRounds: 2 },
  )
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval', r.error)
  assert.ok(!input[3].includes('You may finish directly'))
  assert.equal(r.events.filter((e) => e.round).length, 4)
  assert.equal(r.events.filter((e) => e.kind === 'issue').length, 2)
  assert.deepEqual(
    r.changes.map((c) => c.path),
    ['report.txt'],
  )
})

test('planning can restrict an advisory assignment to a short report and block file proposals', async (t) => {
  const { opt } = setup(t, [
    { ...plan, jobs: [{ ...job, writesFiles: false }] },
    ready,
    answer('rate checked'),
    review,
  ])
  const invoke = opt.invoke
  const short: boolean[] = []
  opt.invoke = async (...args) => {
    short.push(!!args[5])
    if (args[1].includes('(developer)')) {
      assert.match(args[1], /Return files: \[\] only/)
      assert.deepEqual((args[3]!.properties as { files: unknown }).files, { const: [] })
    }
    return invoke(...args)
  }
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'done', r.error)
  assert.deepEqual(r.changes, [])
  assert.deepEqual(short, [false, true, true, false])
  assert.equal(r.events.filter((e) => e.kind === 'issue').length, 1)
})

test('a verbatim or punctuation-only echo is charged as a failed attempt and never entered as evidence', async (t) => {
  const { opt, input } = setup(t, [
    plan,
    ask('analyst', 'Price in kWh?'),
    answer('Ｐｒｉｃｅ　ｉｎ　ＫＷＨ！'),
    answer('???'),
    answer('1.20 per kWh for this contract'),
    ready,
    review,
  ])
  opt.profiles.push(defaultProfile(randomUUID(), 'ollama'))
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval', r.error)
  assert.equal(r.calls, 7)
  assert.equal(r.events.filter((e) => e.charge?.ok === false).length, 2)
  assert.match(input[3], /不要复述问题/)
  assert.equal(r.events.filter((e) => e.exchange === 'answer').length, 1)
  assert.equal(data(input[6]).discussion[1].answer, '1.20 per kWh for this contract')
})

const reject = {
  ...review,
  approved: false,
  feedback: 'Missing a check of the original units',
  mustChange: ['report.txt'],
}
const revised = { ...ready, files: [{ path: 'report.txt', content: '12.50 cents' }] }
const followUp = [
  plan,
  ready,
  reject,
  ask('researcher', 'Source units?'),
  ask('analyst', 'What is the converted value?'),
  answer('12.5 cents'),
  answer('Dollars converted to 12.5 cents'),
  revised,
  review,
]

test('after rejection the leader can consult independently and a repair thread always reserves its final review', async (t) => {
  const { opt, input, snapshots } = setup(t, followUp)
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval', r.error)
  assert.equal(r.calls, 9)
  assert.equal(r.revision, 1)
  assert.match(input[3], /original units/)
  assert.match(input[4], /You may finish directly/)
  for (const n of [5, 6, 7]) assert.match(input[n], /Conclude now/)
  assert.equal(data(input[8]).discussion[3].answer, 'Dollars converted to 12.5 cents')
  assert.equal(data(input[8]).discussion[3].revision, 1)
  assert.equal(data(input[8]).files[0].content, '12.50 cents')
  assert.deepEqual(
    r.events.filter((e) => e.revision).map((e) => [e.from, e.to, e.sourceCall, e.replyTo]),
    [
      ['leader', 'researcher', 4, undefined],
      ['researcher', 'analyst', 5, 4],
      ['analyst', 'researcher', 6, 5],
      ['researcher', 'leader', 7, 4],
      ['leader', 'reviewer', 8, 7],
    ],
  )
  const trace = handoffs(r, reviewTrack)
  assert.deepEqual(
    trace.map(({ e }) => e.sourceCall),
    [2, 3, 4, 5, 6, 7, 8, 9],
  )
  assert.equal(handoffs(r, 'a').length, 2)
  const focus = teamActivity(snapshots[5]).find((m) => m.id === 'researcher')?.focus
  assert.match(focus ?? '', /等待 Analyst · 修订 1 · 第2轮/)
  const dbPath = join(opt.project.root, 'repair.sqlite')
  for (const snapshot of snapshots.slice(2)) {
    let db = new Store(dbPath)
    db.saveRun(snapshot)
    db.close()
    db = new Store(dbPath)
    const saved = db.run(snapshot.id)!
    db.close()
    const start = saved.calls
    const hint = recovery(saved)?.next
    if (start === 4) assert.equal(hint, '待 Researcher 答复 Team Leader')
    if (start === 5) assert.equal(hint, '待 Analyst 答复 Researcher')
    if (start === 6) assert.equal(hint, '待 Researcher 答复 Team Leader')
    if (start === 7) assert.equal(hint, '待 Team Leader 整合答复')
    if (start === 8) assert.equal(hint, '已修订，待复核')
    const next = setup(t, followUp.slice(start))
    const fresh = await new Engine({ ...opt, saved, save() {}, invoke: next.opt.invoke }).start()
    assert.equal(fresh.stage, 'approval', 'restart from ' + start + ': ' + fresh.error)
    assert.deepEqual(next.input, input.slice(start))
    assert.deepEqual(
      fresh.events.filter((e) => e.exchange).map((e) => [e.sourceCall, e.exchange]),
      r.events.filter((e) => e.exchange).map((e) => [e.sourceCall, e.exchange]),
    )
  }
})

test('a revision can neither bypass the required edit nor use the independent reviewer as a co-author', async (t) => {
  const { opt, input } = setup(t, [
    plan,
    ready,
    reject,
    ask('reviewer', 'What units?'),
    ready,
    revised,
    review,
  ])
  opt.profiles.push(defaultProfile(randomUUID(), 'ollama'))
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval', r.error)
  assert.match(input[4], /审核员不参与起草/)
  assert.match(input[5], /未修改 report.txt/)
  assert.equal(r.events.filter((e) => e.kind === 'issue').length, 2)
  const tight = setup(t, [plan, ready, reject, revised, review], { calls: 5 })
  const limited = await new Engine(tight.opt).start()
  assert.equal(limited.stage, 'approval')
  assert.match(tight.input[3], /Conclude now/)
})

test('a failed optional peer returns control without fabricating a reply, even after reopening', async (t) => {
  const original = 'Which units are in the source?'
  const replies = [
    plan,
    ask('analyst', original),
    ask('researcher', original),
    answer('USD per item'),
    ready,
    review,
  ]
  const { opt, input } = setup(t, replies, { calls: 7 })
  const failed = defaultProfile(randomUUID(), 'ollama')
  opt.profiles.push(failed)
  opt.roles = opt.roles.map((r) => (r.id === 'analyst' ? { ...r, pin: failed.id } : r))
  const handle = opt.invoke
  const snapshots: StoredRun[] = []
  let failures = 0
  opt.invoke = async (...args) => {
    if (args[0].id === failed.id) {
      failures++
      throw new ConnectionBlocked('unavailable test model')
    }
    return handle(...args)
  }
  opt.save = (r) => {
    if (r.events.at(-1)?.unavailable) snapshots.push(structuredClone(r))
  }
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval', r.error)
  assert.equal(failures, 1)
  assert.equal(r.calls, 7)
  const notice = r.events.find((e) => e.unavailable)
  assert.equal(notice?.kind, 'issue')
  assert.equal(notice?.from, 'system')
  assert.equal(notice?.replyTo, 2)
  assert.equal(notice?.sourceCall, undefined)
  assert.equal(notice?.unavailable, 'analyst')
  assert.equal(notice?.to, 'developer')
  assert.equal(openQuestions(r).length, 0)
  assert.equal(r.events.filter((e) => e.exchange === 'answer').length, 1)
  assert.equal(handoffs(r, 'a').filter(({ e }) => e.unavailable).length, 1)
  assert.equal(teamActivity(r).find((m) => m.id === 'analyst')?.state, 'unavailable')
  assert.equal(data(input[2]).discussion.at(-1).exchange, 'unavailable')
  assert.ok(!data(input[2]).specialists.some((p: { id: string }) => p.id === 'analyst'))
  assert.doesNotMatch(input[2], /unavailable test model/)
  assert.equal(data(input[5]).discussion[1].unavailable, 'analyst')
  assert.equal(data(input[5]).discussion[3].answer, 'USD per item')
  const saved = snapshots[0]
  saved.stage = 'interrupted'
  assert.equal(recovery(saved)?.next, '待 Developer 重新判断')
  const next = setup(t, replies.slice(2))
  const again = await new Engine({ ...opt, saved, invoke: next.opt.invoke, stats: {} }).start()
  assert.equal(again.stage, 'approval', again.error)
  assert.deepEqual(next.input, input.slice(2))
  assert.equal(again.events.filter((e) => e.unavailable).length, 1)
  assert.equal(again.calls, r.calls)
})
test('an echo on the last available check cannot consume final delivery and review', async (t) => {
  const { opt, input } = setup(
    t,
    [plan, ask('analyst', 'Verify dollars?'), answer('Verify dollars?'), ready, review],
    { calls: 5 },
  )
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval', r.error)
  assert.equal(r.calls, 5)
  assert.deepEqual(
    callLog(r).map((c) => c.route?.activity),
    ['plan', 'work', 'answer', 'reassess', 'review'],
  )
  assert.match(input[3], /Conclude now/)
  assert.match(input[3], /No verified answer/)
  assert.equal(r.events.filter((e) => e.exchange === 'answer').length, 0)
  assert.equal(openQuestions(r).length, 0)
})
test('a failed nested request unwinds exactly one level and returns to the question owner', async (t) => {
  const { opt, input } = setup(
    t,
    [
      plan,
      ask('analyst', 'Precision?'),
      ask('designer', 'Table format?'),
      answer('Table format?'),
      answer('Source price specifies two decimals'),
      ready,
      review,
    ],
    { calls: 7 },
  )
  const r = await new Engine(opt).start()
  assert.equal(r.stage, 'approval', r.error)
  assert.equal(data(input[4]).question, 'Precision?')
  assert.equal(data(input[4]).discussion.at(-1).unavailable, 'designer')
  assert.equal(r.events.find((e) => e.exchange === 'answer')?.replyTo, 2)
  assert.equal(openQuestions(r).length, 0)
})
