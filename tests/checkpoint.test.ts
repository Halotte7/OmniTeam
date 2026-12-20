import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync, writeFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { callLimit, defaults, defaultProfile, type RequestSpec } from '../src/shared'
import { Engine, type Setup } from '../src/core/engine'
import { Store } from '../src/core/store'
import { callLog, totals } from '../src/core/router'
import { recovery, publicRun, type StoredRun } from '../src/core/checkpoint'

const plan = {
  strategy: 'work in order',
  jobs: [
    { id: 'a', role: 'developer', task: 'code', deps: [], level: 2 },
    { id: 'b', role: 'analyst', task: 'audit', deps: ['a'], level: 1 },
  ],
}
const file = (content: string) => ({
  message: 'report ' + content,
  files: [{ path: 'draft.md', content }],
})
const review = { approved: true, feedback: 'checked', delivery: 'accepted', memory: 'note' }
const replies = [
  plan,
  { message: 'clarify', ask: { to: 'designer', question: 'which color?' } },
  { message: 'blue' },
  file('blue'),
  file('ice'),
  { message: 'choose ice' },
  file('ice'),
  { ...review, approved: false, mustChange: ['draft.md'] },
  file('indigo'),
  review,
]

function fixture(t: TestContext, spec: Partial<RequestSpec> = {}) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'omni-recover-')))
  const base = join(root, 'cache')
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const inputs: string[] = []
  let next = 0
  const snapshots: StoredRun[] = []
  const opt: Setup = {
    base,
    project: { id: randomUUID(), name: 'restorable', root, memory: 'team fact' },
    spec: {
      goal: 'Build',
      budget: 0,
      calls: 20,
      selected: [],
      folder: '',
      mode: 'guided',
      parallel: 2,
      useMemory: true,
      allowFiles: true,
      ...spec,
    },
    profiles: [defaultProfile(randomUUID())],
    roles: defaults,
    credentials: {},
    stats: {},
    git: false,
    save: (r) => {
      if (r.events.at(-1)?.charge?.ok && r.events.at(-1)?.charge?.sequence === snapshots.length + 1)
        snapshots.push(JSON.parse(JSON.stringify(r)))
    },
    invoke: async (_p, prompt) => {
      inputs.push(prompt)
      return { text: JSON.stringify(replies[next++]), input: 50, output: 20 }
    },
  }
  return { opt, snapshots, inputs }
}

test('each committed reply survives power loss without duplicating calls or messages, including conflict and repair', async (t) => {
  const { opt, snapshots, inputs } = fixture(t)
  const expected = await new Engine(opt).start()
  assert.equal(expected.stage, 'approval', expected.error)
  assert.equal(snapshots.length, replies.length)
  assert.equal(expected.journal, undefined)
  const dbPath = join(opt.project.root, 'checkpoint.sqlite')
  for (const snapshot of snapshots) {
    const n = snapshot.calls
    let db = new Store(dbPath)
    db.saveRun(snapshot)
    db.close()
    db = new Store(dbPath)
    const saved = db.run(snapshot.id)!
    db.close()
    assert.equal(saved.stage, 'interrupted')
    assert.equal(recovery(saved)?.saved, n)
    assert.equal('journal' in publicRun(saved), false)
    const called: string[] = []
    const engine = new Engine({
      ...opt,
      saved,
      save: () => {},
      invoke: async (_p, prompt) => {
        const i = n + called.length
        called.push(prompt)
        return { text: JSON.stringify(replies[i]), input: 50, output: 20 }
      },
    })
    assert.equal(called.length, 0)
    const r = await engine.start()
    assert.equal(r.stage, 'approval', 'recovery from call ' + n + ': ' + r.error)
    assert.equal(r.id, expected.id)
    assert.equal(r.restarts, 1)
    assert.equal(r.calls, replies.length)
    assert.deepEqual(called, inputs.slice(n))
    assert.deepEqual(r.changes, expected.changes)
    assert.deepEqual(totals(r), totals(expected))
    assert.equal(r.revision, 1)
    assert.equal(r.journal, undefined)
    const messages = (v: StoredRun) =>
      v.events.flatMap((e) => (e.exchange ? [[e.exchange, e.sourceCall, e.text]] : []))
    assert.deepEqual(messages(r), messages(expected))
    assert.equal(saved.stage, 'interrupted')
  }
  assert.equal(
    readdirSync(join(opt.base, expected.id)).filter((x) => x.startsWith('resume-')).length,
    replies.length,
  )
})

test('new output collisions and changes to files, memory, accounts, role duties, project or cap invalidate recovery', async (t) => {
  const { opt, snapshots } = fixture(t, { selected: ['input.md'] })
  const input = join(opt.project.root, 'input.md')
  writeFileSync(input, 'one')
  await new Engine(opt).start()
  const saved: StoredRun = { ...snapshots[3], stage: 'interrupted' }
  assert.doesNotThrow(() => new Engine({ ...opt, saved }))
  const profile = opt.profiles[0]
  for (const patch of [
    { spec: { ...opt.spec, calls: 39 } },
    { project: { ...opt.project, memory: 'changed' } },
    { project: { ...opt.project, id: randomUUID() } },
    { profiles: [{ ...profile, separateLogin: true }] },
    { credentials: { [profile.id]: randomUUID() } },
    { roles: defaults.map((r) => ({ ...r, duty: 'changed' })) },
  ])
    assert.throws(() => new Engine({ ...opt, ...patch, saved }), /授权/)
  writeFileSync(input, 'two')
  assert.throws(() => new Engine({ ...opt, saved }), /授权/)
  writeFileSync(input, 'one')
  writeFileSync(join(opt.project.root, 'draft.md'), 'external edit')
  assert.throws(() => new Engine({ ...opt, saved }), /修改/)
})

test('lost subscription dispatch remains missing, uses one call, and recovery always requires file approval', async (t) => {
  const { opt, snapshots } = fixture(t, { mode: 'auto' })
  const initial = new Engine(opt)
  opt.save = (r) => {
    if (r.events.at(-1)?.route?.sequence === 5) {
      snapshots.push(JSON.parse(JSON.stringify(r)))
      initial.stop()
    }
  }
  const stopped = await initial.start()
  assert.equal(stopped.stage, 'stopped')
  const saved: StoredRun = { ...snapshots[0], stage: 'interrupted' }
  assert.equal(saved.jobs[0].state, 'done')
  let index = 4
  const r = await new Engine({
    ...opt,
    saved,
    save: () => {},
    invoke: async () => ({
      text: JSON.stringify(replies[index++]),
      input: 2,
      output: 3,
    }),
  }).start()
  assert.equal(r.stage, 'approval', r.error)
  assert.equal(r.calls, 11)
  assert.equal(r.delivery, undefined)
  assert.equal(callLog(r)[4].route?.lost, true)
  assert.equal(callLog(r)[4].charge, undefined)
  assert.equal(totals(r).unknown, 1)
  assert.ok(!readdirSync(opt.project.root).includes('draft.md'))
  assert.equal(recovery({ ...saved, reserved: 1 })?.reason?.includes('付费'), true)
  const lost = structuredClone(saved)
  lost.events.at(-1)!.route!.billing = 'api'
  assert.throws(() => new Engine({ ...opt, saved: lost }), /付费/)
  assert.throws(() => new Engine({ ...opt, saved: { ...saved, calls: saved.spec.calls } }), /上限/)
})

test('an exhausted eight-call run needs a specific extension and reuses negotiation and rejection without raising the dollar budget', async (t) => {
  const { opt, inputs } = fixture(t, { calls: 8, budget: 2, mode: 'auto' })
  const first = await new Engine(opt).start()
  assert.equal(first.stage, 'failed')
  assert.match(first.error!, /调用次数上限/)
  assert.equal(first.calls, 8)
  assert.equal(recovery(first)?.extendBy, 32)
  for (const additional of [undefined, 0, -1, 1.1, 33])
    assert.throws(() => new Engine({ ...opt, saved: first, additional }), /上限/)
  assert.throws(() => new Engine({ ...opt, saved: { ...first, reserved: 1 }, additional: 2 }), /付费/)
  assert.equal(inputs.length, 8)
  const repair = await new Engine({ ...opt, saved: first, additional: 1 }).start()
  assert.equal(repair.calls, 9)
  assert.equal(repair.stage, 'failed')
  assert.match(inputs[8], /Fix the specific review findings/)
  assert.equal(recovery(repair)?.extendBy, 31)
  const end = await new Engine({ ...opt, saved: repair, additional: 1 }).start()
  assert.equal(end.calls, 10)
  assert.equal(callLimit(end), 10)
  assert.equal(end.spec.calls, 8)
  assert.equal(end.spec.budget, 2)
  assert.equal(end.stage, 'approval', end.error)
  assert.equal(end.events.filter((e) => e.exchange === 'decision').length, 1)
  assert.equal(end.events.filter((e) => e.exchange === 'feedback').length, 1)
  assert.equal(end.changes[0].content, 'indigo')
  assert.equal(first.additionalCalls, undefined)
  assert.equal(inputs.length, 10)
})
test('an approved extension never reopens a settled arbitration that skipped optional discussion', async (t) => {
  const { opt } = fixture(t, { calls: 5 })
  let step = 0
  const flow = [
    plan,
    file('one'),
    file('two'),
    file('merged'),
    { ...review, approved: false, mustChange: ['draft.md'] },
    file('fixed'),
    review,
  ]
  opt.invoke = async () => ({ text: JSON.stringify(flow[step++]), input: 100, output: 9 })
  const stuck = await new Engine(opt).start()
  assert.equal(stuck.stage, 'failed')
  assert.equal(stuck.calls, 5)
  assert.equal(recovery(stuck)?.extendBy, 35)
  const replay = await new Engine({ ...opt, saved: stuck, additional: 5 }).start()
  assert.equal(replay.stage, 'approval', replay.error)
  assert.equal(replay.calls, 7)
  assert.equal(replay.events.filter((e) => e.exchange === 'proposal').length, 0)
  assert.equal(replay.events.filter((e) => e.exchange === 'decision').length, 1)
})
