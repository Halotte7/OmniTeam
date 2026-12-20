// A deterministic, loopback-only load test of the packaged worker, SQLite and
// both views of the IPC protocol. No live account, CLI or external model is used.
import { withWorker } from './upgrade-data.mjs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, resolve, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const dir = resolve(process.env.OMNI_VERIFY_DIR || 'release/debug')
const rounds = Number(process.argv[2] ?? 5)
assert.ok(Number.isInteger(rounds) && rounds >= 1 && rounds <= 100)
// Exercise a ten-minute model timeout with two slow concurrent requests.
// Most CI runs use the fast path. Use --slow to wait real wall-clock time.
const slow = process.argv.includes('--slow')
const waitMs = slow ? 315_000 : 0
const checkpoint = process.argv.includes('--checkpoint')
const hold = process.argv.includes('--hold')
assert.ok(!hold || checkpoint, 'Use --hold with --checkpoint')
assert.ok(!checkpoint || rounds === 1, 'Use one workflow for a checkpoint test')

const paceArgument = process.argv.find((arg) => arg.startsWith('--pace-seconds='))
const pace = paceArgument == null ? 0 : Number(paceArgument.split('=')[1]) * 1000
if (paceArgument) {
  assert.ok(Number.isInteger(pace / 1000) && pace >= 1000 && pace <= 900000)
  assert.ok(rounds === 1 && !checkpoint && !slow, 'Use --pace-seconds on one unmodified workflow')
}

const home = await mkdtemp(join(tmpdir(), 'omni-soak-'))
const roles = ['developer', 'analyst', 'researcher', 'designer', 'architect', 'developer']
const jobs = roles.map((role, i) => ({ id: 's' + i, task: 'section ' + i, role, level: 2, deps: [] }))
let iteration,
  files,
  open = 0,
  peak = 0,
  calls = 0,
  err,
  pause,
  full
const latency = []
const measure = async (op) => {
  const t = performance.now()
  const s = await op()
  latency.push(performance.now() - t)
  return s
}
async function handle(req, res) {
  if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'soak' }] }))
  if (req.url === '/api/show') return res.end(JSON.stringify({ details: { family: 'fixture' } }))
  if (req.url !== '/api/chat') return res.writeHead(404).end()
  let body = ''
  req.setEncoding('utf8')
  for await (const chunk of req) body += chunk
  const prompt = JSON.parse(body).messages[0].content
  const ctx = JSON.parse(prompt.split('\nPROJECT DATA:\n')[1].split('\n')[0])
  const data = JSON.parse(prompt.split('\nTEAM DATA:\n')[1].split('\n')[0])
  const response =
    data.response ??
    (data.discussion?.at(-1)?.exchange === 'answer' ? data.discussion.at(-1).text : undefined)
  assert.equal(ctx.goal, 'load ' + iteration)
  assert.equal(ctx.projectMemory, '【约束】Use kWh')
  const sender = prompt.match(/^You are .+?\((\w+)\)/)[1]
  ++calls
  peak = Math.max(peak, ++open)
  if (pace && calls > 5 && calls <= 34) await delay(pace)
  let out
  if (data.allowFiles) {
    assert.equal(sender, 'leader')
    out = { strategy: 'Compare independent proposals', jobs }
  } else if (data.job && !data.question && !response) {
    if (open === 4) full.resolve()
    await pause.promise
    if (waitMs && iteration === 1 && ['section 0', 'section 1'].includes(data.job)) {
      if (data.job === 'section 1')
        res.writeHead(200, { 'Content-Type': 'application/json' }).flushHeaders()
      await delay(waitMs)
    }
    out = { message: 'Check units', ask: { to: 'leader', question: 'Units for ' + data.job + '?' } }
  } else if (data.question && !response) {
    assert.equal(sender, 'leader')
    out = { message: 'kWh for ' + (data.task || data.job) }
  } else if (response) {
    assert.equal(response, 'kWh for ' + data.job)
    out = {
      message: 'Results for ' + data.job,
      files: files.map((path) => ({ path, content: data.job + ' ' + path + ' kWh' })),
    }
  } else if (data.candidates) {
    assert.equal(data.candidates.length, 6)
    if ('advice' in data) {
      assert.equal(data.advice, 'Compare ' + data.path)
      out = { message: 'Merged ' + data.path, files: [{ path: data.path, content: 'v0' }] }
    } else out = { message: 'Compare ' + data.path }
  } else if (data.feedback) {
    const revision = data.amendment ? 2 : 1
    assert.equal(sender, 'leader')
    out = {
      message: 'Updated ' + revision,
      files: files.map((path) => ({ path, content: 'v' + revision })),
    }
  } else {
    assert.equal(sender, 'reviewer')
    const version = data.files[0].content
    const ok = version === 'v2'
    assert.ok(data.files.every((f) => f.content === version))
    out = {
      approved: ok,
      feedback: 'Checked ' + version,
      delivery: 'Audit complete',
      memory: '',
      mustChange: ok ? [] : files,
    }
  }
  await delay(8 + (calls % 9))
  --open
  res.end(
    JSON.stringify({
      message: { content: JSON.stringify(out) },
      prompt_eval_count: 121,
      eval_count: 23,
    }),
  )
}
const server = createServer((req, res) => {
  handle(req, res).catch((e) => {
    err = e
    res.writeHead(400).end()
  })
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const id = randomUUID()
const start = performance.now()
const startClock = Date.now()
let root,
  seen = 0,
  messages = 0
async function poll(api, condition) {
  for (let n = 0; n < 1500; ++n) {
    if (err) throw err
    const s = await measure(() => api('state'))
    if (s.run?.stage === 'failed') throw Error(s.run.error)
    if (condition(s)) return s
    await delay(15)
  }
  throw Error('Timed out at call ' + calls)
}
let parked
async function keepPaused(api) {
  const initial = await poll(
    api,
    (s) => s.run.events.filter((e) => e.exchange === 'question').length === 4,
  )
  const { run } = initial
  assert.equal(run.calls, 5)
  assert.equal(run.timing.running, false)
  assert.equal(open, 0)
  const start = Date.now()
  if (hold) {
    assert.ok(process.stdin.isTTY, 'Use an interactive terminal for --hold')
    const input = createInterface({ input: process.stdin, output: process.stdout })
    try {
      console.log(
        'Paused at',
        new Date(start).toISOString(),
        'with four pending questions. Enter continue to shelve and restart.',
      )
      const [line] = await once(input, 'line', { signal: AbortSignal.timeout(12 * 3600000) })
      assert.equal(line.trim(), 'continue')
    } finally {
      input.close()
    }
  } else await delay(1200)
  const current = await api('state')
  assert.ok(current.run.paused)
  assert.deepEqual(current.run.events, run.events)
  assert.deepEqual(current.run.timing, run.timing)
  assert.equal(calls, 5)
  assert.deepEqual(await readdir(root), [])
  await assert.rejects(api('shelve', randomUUID(), true), /任务已切换/)
  await api('shelve', run.id, true)
  const { run: saved } = await poll(api, (s) => !s.busy && s.run.stage === 'shelved')
  assert.equal(saved.recovery.saved, 5)
  assert.equal(saved.recovery.remaining, 35)
  assert.ok(!saved.timing.running)
  assert.ok(saved.timing.elapsed - run.timing.elapsed < 1000)
  console.log(
    'OK paused and shelved',
    JSON.stringify({
      pauseStarted: new Date(start).toISOString(),
      shelved: new Date(saved.recovery.at).toISOString(),
      pausedMs: Date.now() - start,
      activeMs: saved.timing.elapsed,
      saved: saved.recovery.saved,
      remaining: saved.recovery.remaining,
    }),
  )
  return saved
}
async function reopen(api) {
  const s = await poll(api, (s) => s.status[id] === '本地模型可用')
  const runId = parked.id
  assert.equal(s.run.stage, 'shelved')
  assert.equal(s.run.id, runId)
  assert.deepEqual(s.run.events, parked.events)
  assert.deepEqual(s.run.timing, parked.timing)
  assert.equal(s.backlog, 1)
  assert.equal(s.busy, false)
  const { digest } = await api('previewRecovery', { runId })
  await assert.rejects(api('recover', { runId, digest }), /授权/)
  assert.equal(calls, 5)
  const approved = Date.now()
  assert.equal(await api('recover', { runId, digest, consent: true }), runId)
  const r = await finish(api, runId)
  assert.equal(r.restarts, 1)
  assert.equal(r.spec.calls, 40)
  assert.equal(r.events.filter((e) => e.exchange === 'question').length, 6)
  const next = r.events.filter((e) => e.route).slice(5, 9)
  assert.ok(next.every((e) => e.at >= approved && e.route.activity === 'answer'))
  assert.deepEqual(next.map((e) => e.job).sort(), ['s0', 's1', 's2', 's3'])
  assert.ok(r.timing.elapsed - parked.timing.elapsed <= Date.now() - approved + 1000)
  console.log(
    'OK four suspended callers resumed on a fresh worker, 35 new requests, active milliseconds',
    r.timing.elapsed,
  )
}
// Slow down only the five waves after the initial pause and the first fifteen
// file arbitration steps. The last proposal arrives *after* the shelf request.
// A fresh process must reuse seven decisions and that pending recommendation.
async function drainLastProposal(api, runId) {
  const beginning = Date.now()
  const deadline = beginning + 24 * pace + 90000
  let last = 0
  let requested
  while (Date.now() < deadline) {
    if (err) throw err
    const panel = await measure(() => api('state', undefined, true))
    const { run } = panel
    assert.equal(run.id, runId)
    assert.deepEqual(run.changes, [])
    if (run.stage === 'failed') throw Error(run.error)
    assert.ok(run.calls <= 34 && calls <= 34)
    if (calls !== last) {
      last = calls
      console.log(new Date().toISOString(), 'paced', run.stage, last, 'requests', open, 'active')
    }
    if (run.stage === 'shelved' && !panel.busy) break
    if (!requested && calls === 34) {
      assert.equal(run.stage, 'negotiating')
      assert.equal(open, 1)
      assert.equal(run.events.filter((e) => e.charge).length, 33)
      assert.equal(run.events.filter((e) => e.exchange === 'decision').length, 7)
      requested = Date.now()
      await api('shelve', runId, true)
    }
    await delay(Math.min(2000, pace / 8))
  }
  assert.ok(requested, 'Did not reach the eighth proposal in time')
  const s = await api('state')
  assert.equal(s.run.stage, 'shelved')
  assert.equal(s.busy, false)
  assert.equal(calls, 34)
  assert.equal(open, 0)
  assert.equal(s.run.recovery.saved, 34)
  assert.equal(s.run.recovery.remaining, 6)
  assert.equal(s.run.recovery.next, '继续合并提案并审核')
  assert.equal(s.run.timing.running, false)
  assert.ok(s.run.timing.elapsed >= 20 * (pace - 20))
  assert.ok(s.run.timing.elapsed <= Date.now() - startClock + 1000)
  assert.deepEqual(await readdir(root), [])
  console.log(
    'OK drained during negotiation',
    JSON.stringify({
      start: new Date(beginning).toISOString(),
      request: new Date(requested).toISOString(),
      saved: new Date(s.run.recovery.at).toISOString(),
      activeMs: s.run.timing.elapsed,
      calls,
    }),
  )
  return s.run
}

async function finishNegotiation(api) {
  const s = await poll(api, (s) => s.status[id] === '本地模型可用')
  const runId = parked.id
  assert.equal(s.run.id, runId)
  assert.equal(s.run.stage, 'shelved')
  assert.deepEqual(s.run.events, parked.events)
  assert.deepEqual(s.run.timing, parked.timing)
  const { digest } = await api('previewRecovery', { runId })
  await assert.rejects(api('recover', { runId, digest }), /授权/)
  assert.equal(calls, 34)
  assert.equal(await api('recover', { runId, digest, consent: true }), runId)
  const r = await finish(api, runId)
  assert.equal(r.restarts, 1)
  assert.equal(r.spec.calls, 40)
  assert.equal(r.events.filter((e) => e.exchange === 'proposal').length, 8)
  assert.equal(r.events.filter((e) => e.exchange === 'decision').length, 8)
  assert.ok(r.timing.elapsed >= parked.timing.elapsed)
  assert.ok(r.timing.elapsed <= Date.now() - startClock + 1000)
  console.log(
    'OK restarted with seven decisions and eighth proposal, six new calls',
    new Date().toISOString(),
  )
}

async function finish(api, runId) {
  const end = await poll(api, (s) => !s.busy && s.run.stage === 'approval')
  const r = end.run
  assert.equal(r.id, runId)
  assert.equal(r.calls, 40)
  assert.equal(r.revision, 2)
  assert.equal(r.jobs.filter((j) => j.state === 'done').length, 6)
  assert.equal(r.changes.length, 8)
  assert.equal(r.reserved, 0)
  assert.equal(end.history.length, iteration)
  assert.ok(!('journal' in r))
  const p = await measure(() => api('state', undefined, true))
  assert.deepEqual(p.run.changes, [])
  assert.equal(p.projects.length, 0)
  assert.ok(!('journal' in p.run))
  assert.deepEqual(p.run.events, r.events)
  const routes = r.events.filter((e) => e.route)
  const receipts = r.events.filter((e) => e.charge)
  assert.equal(routes.length, 40)
  assert.equal(receipts.length, 40)
  assert.ok(
    routes.every(
      ({ route }) =>
        receipts.filter((e) => e.charge.ok && e.charge.sequence === route.sequence).length === 1,
    ),
  )
  const exchanges = r.events.filter((e) => e.exchange)
  assert.equal(exchanges.length, 46)
  for (const e of exchanges) {
    const source = routes.find((a) => a.route.sequence === e.sourceCall)
    assert.equal(source?.to, e.from)
    if (e.exchange !== 'assignment') assert.equal(source.job, e.job)
  }
  assert.equal(new Set(exchanges.map((e) => e.sourceCall)).size, 40)
  assert.equal((await readdir(root)).length, iteration - 1)
  await api('approve', { runId, accept: true })
  for (const f of files) assert.equal(await readFile(join(root, f), 'utf8'), 'v2')
  assert.equal(calls, iteration * 40)
  assert.equal(peak, 4)
  assert.equal(open, 0)
  seen += 1
  messages += exchanges.length
  return r
}
try {
  await withWorker(
    dir,
    home,
    async (api) => {
      const s = await api('state')
      const project = s.projectId
      root = s.projects[0].root
      assert.equal(root, join(home, 'projects', '我的工作区'))
      await api('memory', {
        project,
        version: 0,
        edit: { action: 'create', kind: 'rule', text: 'Use kWh' },
      })
      await api('model', {
        profile: {
          ...s.profiles[0],
          provider: 'ollama',
          id,
          model: 'soak',
          localPort: server.address().port,
        },
      })
      await poll(api, (s) => s.status[id] === '本地模型可用')
      for (iteration = 1; iteration <= rounds; ++iteration) {
        const folder = 'out' + iteration
        files = Array.from({ length: 8 }, (_, i) => folder + '/record' + i + '.txt')
        const spec = {
          goal: 'load ' + iteration,
          workers: [...new Set(roles)],
          includeAll: true,
          mode: 'guided',
          calls: 40,
          budget: 0,
          selected: [],
          parallel: 4,
          folder,
          localOnly: true,
          allowFiles: true,
          useMemory: true,
          timeoutMinutes: pace ? 20 : 10,
        }
        full = Promise.withResolvers()
        pause = Promise.withResolvers()
        const sharedDigest = (await api('previewShared', { project, spec })).digest
        const runId = await api('start', { project, spec, models: [id], consent: false, sharedDigest })
        await poll(
          api,
          (s) => open === 4 && s.run.jobs.filter((j) => j.state === 'running').length === 4,
        )
        await full.promise
        await api('pause')
        const pausedAt = performance.now()
        pause.resolve()
        if (waitMs && iteration === 1) {
          const pending = await poll(api, (s) => s.run.events.filter((e) => e.charge).length === 3)
          assert.equal(pending.run.calls, 5)
          console.log('Two concurrent requests waiting for headers and body while dispatch is paused')
          while (performance.now() - pausedAt < waitMs - 1500) {
            const panel = await measure(() => api('state', undefined, true))
            assert.ok(panel.run.paused)
            assert.equal(panel.run.calls, 5)
            assert.equal(panel.run.events.filter((e) => e.charge).length, 3)
            assert.equal(calls, 5)
            await delay(2000)
          }
        }
        const suspended = await poll(
          api,
          (s) => s.run.paused && s.run.events.filter((e) => e.charge).length === 5,
        )
        assert.equal(suspended.run.calls, 5)
        if (waitMs && iteration === 1) {
          const slowReceipts = suspended.run.events.filter((e) => e.charge?.ms >= waitMs - 50)
          assert.deepEqual(slowReceipts.map((e) => e.job).sort(), ['s0', 's1'])
          assert.ok(slowReceipts.every((e) => e.charge.ok))
          console.log('OK two 315-second responses, no premature retry or dispatch while paused')
        }
        await delay(70)
        const w = await measure(() => api('state', undefined, true))
        assert.ok(w.run.paused)
        assert.equal(w.run.calls, 5)
        if (checkpoint) {
          parked = await keepPaused(api)
          return
        }
        await api('resume')
        if (pace) {
          parked = await drainLastProposal(api, runId)
          return
        }
        await finish(api, runId)
      }
    },
    {
      timeout:
        30000 + rounds * 25000 + waitMs + (hold ? 12 * 3600000 : 0) + (pace ? 24 * pace + 90000 : 0),
    },
  )
  if (checkpoint) await withWorker(dir, home, reopen, { timeout: 60000 })
  if (pace) await withWorker(dir, home, finishNegotiation, { timeout: 60000 })
  await withWorker(dir, home, async (api) => {
    const s = await api('state')
    assert.equal(s.history.filter((h) => h.stage === 'done').length, rounds)
    assert.equal(s.projects[0].notes[0].text, 'Use kWh')
    assert.equal(s.run.spec.goal, 'load ' + rounds)
    assert.equal((await readdir(root)).length, rounds)
    assert.equal(calls, rounds * 40)
  })
  latency.sort((a, b) => a - b)
  console.log(
    'OK bundled loopback stress and restart',
    JSON.stringify({
      rounds: seen,
      waitMs,
      calls,
      peak,
      messages,
      files: rounds * 8,
      snapshots: latency.length,
      p95ms: +latency[Math.floor(latency.length * 0.95)].toFixed(1),
      maxMs: +latency.at(-1).toFixed(1),
      seconds: +((performance.now() - start) / 1000).toFixed(2),
    }),
  )
} finally {
  pause?.resolve()
  server.closeAllConnections()
  server.close()
  if (dirname(home) === resolve(tmpdir()))
    await rm(home, { recursive: true, force: true, maxRetries: 4 })
}
