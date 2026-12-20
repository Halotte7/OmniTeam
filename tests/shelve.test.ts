import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { defaults, defaultProfile, type Run } from '../src/shared'
import { Store, backlogLimit } from '../src/core/store'
import { Engine, type Setup } from '../src/core/engine'
import { recovery, trackTime, type StoredRun } from '../src/core/checkpoint'
import { RetryLater } from '../src/core/router'

const plan = {
  strategy: 'Verify in parallel',
  jobs: [
    { id: 'a', role: 'developer', task: 'Output costs', level: 1 },
    { id: 'b', role: 'analyst', task: 'Verify units', level: 2 },
  ],
}
const question = { message: 'Unit to verify', ask: { to: 'researcher', question: 'Source unit?' } }
const draft = { message: 'Budget is $6', files: [{ path: 'out.txt', content: '$6' }] }
const simple = { message: 'Units confirmed' }
const review = { approved: true, feedback: 'Both reports verified', delivery: 'Complete' }
function config(t: TestContext) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'omni-shelve-')))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const opt: Setup = {
    base: join(root, 'work'),
    project: { root, name: 'Tariff', id: randomUUID(), memory: '' },
    roles: defaults,
    profiles: [defaultProfile(randomUUID())],
    spec: {
      goal: 'Test units',
      parallel: 2,
      budget: 0,
      calls: 10,
      folder: '',
      mode: 'auto',
      allowFiles: true,
      useMemory: false,
      selected: [],
      dialogueRounds: 3,
    },
    stats: {},
    git: false,
    save: () => {},
    invoke: async () => {
      throw Error('unexpected call')
    },
  }
  return { opt, file: join(root, 'db.sqlite') }
}
const reply = (out: unknown) => ({ text: JSON.stringify(out), input: 6, output: 3 })

test('shelving drains both calls, saves open dialogue, reopens SQLite days later and resumes only missing work', async (t) => {
  const { opt, file } = config(t)
  const ready = Promise.withResolvers<void>()
  const give = Promise.withResolvers<void>()
  let sent = 0
  let db = new Store(file)
  opt.save = (r) => db.saveRun(r)
  opt.invoke = async (_p, prompt, signal) => {
    if (++sent === 1) return reply(plan)
    if (sent === 3) ready.resolve()
    await give.promise
    assert.equal(signal.aborted, false)
    return reply(prompt.includes('(developer)') ? question : simple)
  }
  const engine = new Engine(opt)
  const running = engine.start()
  await ready.promise
  engine.shelve()
  engine.pause()
  assert.equal(engine.run.paused, false)
  assert.equal(engine.run.shelving, true)
  give.resolve()
  const saved = await running
  assert.equal(saved.stage, 'shelved')
  assert.equal(saved.reserved, 0)
  assert.equal(sent, 3)
  assert.equal(saved.timing?.running, false)
  assert.equal(recovery(saved)?.saved, 3)
  assert.match(recovery(saved)!.next, /Researcher 答复 Developer/)
  assert.equal(db.backlogCount(), 1)
  const days = 86400000 * 4
  saved.created -= days
  saved.timing!.at -= days
  saved.ended! -= days
  for (const e of saved.events) e.at -= days
  db.saveRun(saved)
  db.close()
  db = new Store(file)
  const prior = db.run(saved.id)!
  assert.equal(prior.stage, 'shelved')
  assert.equal(db.backlog()[0].at, saved.timing!.at)
  const authorizations: string[] = []
  const resumed = new Engine({
    ...opt,
    saved: prior,
    invoke: async (_p, prompt) => {
      authorizations.push(prompt.split('\n')[0])
      return reply(
        prompt.includes('(researcher)')
          ? { message: 'Unit is USD' }
          : prompt.includes('(reviewer)')
            ? review
            : draft,
      )
    },
  })
  assert.equal(authorizations.length, 0)
  const r = await resumed.start()
  assert.equal(r.stage, 'approval', r.error)
  assert.equal(r.calls, 6)
  assert.equal(r.restarts, 1)
  assert.ok(r.timing!.elapsed < 60000, 'offline days must be excluded')
  assert.equal(r.events.filter((e) => e.exchange === 'question').length, 1)
  assert.equal(r.events.filter((e) => e.exchange === 'answer').length, 1)
  assert.deepEqual(
    authorizations.map((s) => s.match(/\((\w+)\)/)![1]),
    ['researcher', 'developer', 'reviewer'],
  )
  assert.equal(r.changes[0].content, '$6')
  assert.ok(!readdirSync(opt.project.root).includes('out.txt'))
  assert.equal(db.backlog()[0].stage, 'approval')
  db.close()
})

test('shelve while paused before dispatch, while planning and on the last review all produce safe boundaries', async (t) => {
  for (const cut of [0, 1, 4]) {
    const { opt } = config(t)
    let calls = 0
    const engine = new Engine({
      ...opt,
      invoke: async (_p, prompt) => {
        if (++calls === cut) engine.shelve()
        return reply(
          calls === 1
            ? plan
            : prompt.includes('(reviewer)')
              ? review
              : prompt.includes('(developer)')
                ? draft
                : simple,
        )
      },
    })
    if (!cut) engine.pause()
    const started = engine.start()
    if (!cut) engine.shelve()
    const r = await started
    assert.equal(r.stage, 'shelved', r.error)
    assert.equal(recovery(r)?.saved, cut)
    assert.ok(!r.delivery)
    const continued = await new Engine({
      ...opt,
      saved: r,
      invoke: async (_p, prompt) => {
        calls++
        return reply(
          calls === 1
            ? plan
            : prompt.includes('(reviewer)')
              ? review
              : prompt.includes('(developer)')
                ? draft
                : simple,
        )
      },
    }).start()
    assert.equal(continued.stage, 'approval', continued.error)
    assert.equal(calls, 4)
  }
})

test(
  'shelving cancels rate-limit delay immediately, and emergency stop still interrupts drain',
  { timeout: 5000 },
  async (t) => {
    const { opt } = config(t)
    const hold = new Engine({
      ...opt,
      save: (r) => {
        if (r.events.at(-1)?.waitUntil) hold.shelve()
      },
      invoke: async () => {
        throw new RetryLater('busy', 30000)
      },
    })
    const result = await hold.start()
    assert.equal(result.stage, 'shelved', result.error)
    assert.equal(result.calls, 1)
    const cancel = new Engine({
      ...opt,
      stats: {},
      invoke: async (_p, _text, signal) => {
        cancel.shelve()
        cancel.stop()
        signal.throwIfAborted()
        return reply(plan)
      },
    })
    const aborted = await cancel.start()
    assert.equal(aborted.stage, 'stopped')
    assert.equal(aborted.shelving, undefined)
    assert.equal(aborted.reserved, 0)
    assert.ok(!aborted.delivery)
  },
)

test('work inbox includes other projects, retains old checkpoints beyond 100 results and never exposes journal data', (t) => {
  const { opt, file } = config(t)
  const db = new Store(file)
  const r = new Engine(opt).run
  const pending: StoredRun = { ...r, stage: 'shelved', timing: { at: 1, elapsed: 30, running: false } }
  db.saveRun(pending)
  for (let n = 0; n < 120; n++)
    db.saveRun({ ...r, id: randomUUID(), stage: 'done', created: r.created + 1 + n })
  assert.ok(!db.history(r.projectId).find((item) => item.id === pending.id))
  assert.equal(db.backlog()[0].id, pending.id)
  const other = randomUUID()
  for (let n = 0; n < backlogLimit; n++)
    db.saveRun({ ...r, id: randomUUID(), stage: 'approval', created: 100 + n, projectId: other })
  assert.equal(db.backlogCount(), 1 + backlogLimit)
  assert.equal(db.backlog()[0].projectId, other)
  assert.ok(db.hasPending(pending.id))
  assert.equal(db.backlog(backlogLimit)[0].id, pending.id)
  assert.equal(db.backlog().length, backlogLimit)
  assert.ok(!JSON.stringify(db.backlog(1)).includes('journal'))
  db.removeRun(pending.id)
  assert.equal(db.backlogCount(), backlogLimit)
  db.close()
})

test('crash recovery freezes the clock at last save, excluding downtime and inactive pauses', (t) => {
  const { opt, file } = config(t)
  const r: Run = new Engine(opt).run
  r.created = 5
  trackTime(r, 10)
  r.paused = true
  trackTime(r, 15)
  r.paused = false
  trackTime(r, 1000)
  trackTime(r, 1002)
  assert.equal(r.timing!.elapsed, 12)
  let db = new Store(file)
  db.saveRun(r)
  db.close()
  db = new Store(file)
  const interrupted = db.run(r.id)!
  assert.equal(interrupted.stage, 'interrupted')
  assert.deepEqual(interrupted.timing, { at: 1002, running: false, elapsed: 12 })
  assert.equal(recovery(interrupted)?.at, 1002)
  db.close()
})

test('a draft drained at sign-off names its next recipient without re-running the author', async (t) => {
  const { opt } = config(t)
  const sequence = [
    { ...plan, jobs: [plan.jobs[0], { ...plan.jobs[1], deps: ['a'] }] },
    draft,
    simple,
    review,
  ]
  let counter = 0
  const authors: string[] = []
  opt.invoke = async (_p, prompt) => {
    authors.push(prompt.match(/\((\w+)\)/)![1])
    if (counter === 1) engine.shelve()
    return reply(sequence[counter++])
  }
  const engine = new Engine(opt)
  const saved = await engine.start()
  assert.equal(saved.stage, 'shelved')
  assert.match(recovery(saved)!.next, /Developer 的成果已保存，待交给 Analyst/)
  const final = await new Engine({ ...opt, saved }).start()
  assert.equal(final.stage, 'approval', final.error)
  assert.deepEqual(authors, ['leader', 'developer', 'analyst', 'reviewer'])
  assert.equal(final.events.filter((e) => e.from === 'developer' && e.exchange === 'handoff').length, 1)
})
