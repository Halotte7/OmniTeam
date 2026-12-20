// A deterministic, loopback-only load test of the packaged worker, SQLite and
// both views of the IPC protocol. No live account, CLI or external model is used.
import { withWorker } from './upgrade-data.mjs'
import { createServer } from 'node:http'
import { once } from 'node:events'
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
  assert.equal(ctx.goal, 'load ' + iteration)
  assert.equal(ctx.projectMemory, '【约束】Use kWh')
  const sender = prompt.match(/^You are .+?\((\w+)\)/)[1]
  ++calls
  peak = Math.max(peak, ++open)
  let out
  if (data.allowFiles) {
    assert.equal(sender, 'leader')
    out = { strategy: 'Compare independent proposals', jobs }
  } else if (data.job && !data.response) {
    if (open === 4) full.resolve()
    await pause.promise
    if (waitMs && iteration === 1 && ['section 0', 'section 1'].includes(data.job)) {
      if (data.job === 'section 1')
        res.writeHead(200, { 'Content-Type': 'application/json' }).flushHeaders()
      await delay(waitMs)
    }
    out = { message: 'Check units', ask: { to: 'leader', question: 'Units for ' + data.job + '?' } }
  } else if (data.question && !data.response) {
    assert.equal(sender, 'leader')
    out = { message: 'kWh for ' + data.task }
  } else if (data.response) {
    assert.equal(data.response, 'kWh for ' + data.job)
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
          timeoutMinutes: 10,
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
        await api('resume')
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
      }
    },
    { timeout: 30000 + rounds * 25000 + waitMs },
  )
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
