// Windows bundled worker + three loopback streams. No accounts or real models.
// Add --wall-clock for the actual 4, 10 and 20 minute deadlines in parallel.
// The default smoke test substitutes a truncated stream or an HTTP error.
import { tmpdir } from 'node:os'
import { withWorker } from './upgrade-data.mjs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { join, resolve, dirname } from 'node:path'
import { readFile, mkdtemp, readdir, rm } from 'node:fs/promises'
import assert from 'node:assert/strict'
const serverRun = process.argv.includes('--wall-clock')
const dir = resolve(process.env.OMNI_VERIFY_DIR || 'release/debug')
const qa = await mkdtemp(join(tmpdir(), 'omni-clock-'))
const fragment = 'UNVERIFIED_PARTIAL_未完成'
const frame = (content, done = false) =>
  JSON.stringify({
    done,
    message: { content },
    ...(done ? { prompt_eval_count: 23, eval_count: 11 } : {}),
  }) + '\n'
const stream = { 'Content-Type': 'application/x-ndjson; charset=utf-8' }
const began = Date.now()
const at = () => Math.round((Date.now() - began) / 1000)
const log = (min, ...args) => console.log(new Date().toISOString(), at() + 's', min + 'm', ...args)
async function check(minutes) {
  const home = await mkdtemp(join(qa, 't' + minutes + '-'))
  const model = randomUUID()
  const counts = { leader: 0, developer: 0, analyst: 0, reviewer: 0 }
  let error,
    receipt,
    root,
    runId,
    views = 0,
    early,
    peak = 0,
    sawProgress = false,
    closed = false
  const server = createServer(
    (req, res) =>
      void (async () => {
        if (req.url === '/api/tags')
          return res.end(JSON.stringify({ models: [{ name: 'clock-local' }] }))
        if (req.url === '/api/show') return res.end(JSON.stringify({ details: { family: 'local' } }))
        assert.equal(req.url, '/api/chat')
        let body = ''
        req.setEncoding('utf8')
        for await (const s of req) body += s
        const packet = JSON.parse(body)
        assert.equal(packet.stream, true)
        const prompt = packet.messages[0].content
        assert.ok(!prompt.includes(fragment))
        const who = prompt.match(/^You are .+?\((\w+)\)/)?.[1]
        assert.ok(who in counts)
        assert.ok(prompt.includes('shared-clock-' + minutes))
        assert.ok(!prompt.includes('do-not-share-'))
        counts[who]++
        if (who === 'developer' && counts.developer === 1) {
          log(minutes, 'developer waiting', minutes === 10 ? 'without headers' : 'with partial body')
          res.on('close', () => {
            closed = true
            log(minutes, 'first response closed')
          })
          if (minutes !== 10) res.writeHead(200, stream).write(frame(fragment))
          if (!serverRun) {
            if (minutes === 10) return res.writeHead(503, { 'Retry-After': '1' }).end()
            await delay(1250)
            res.end()
          }
          return
        }
        const result = {
          leader: {
            strategy: 'Use two separate clock documents',
            jobs: [
              { id: 'a', role: 'developer', task: 'Test the delayed request', level: 1, deps: [] },
              { id: 'b', role: 'analyst', task: 'Write independent output', level: 1, deps: [] },
            ],
          },
          developer: {
            message: 'Retry delivered',
            files: [{ path: 'retry.txt', content: 'ok-' + minutes }],
          },
          analyst: {
            message: 'Elapsed time checked',
            files: [{ path: 'timer.txt', content: 'clock-' + minutes }],
          },
          reviewer: {
            approved: true,
            feedback: 'Both requested strings verified',
            delivery: 'Two files',
            memory: '',
          },
        }[who]
        if (who === 'reviewer')
          assert.ok(prompt.includes('ok-' + minutes) && prompt.includes('clock-' + minutes))
        const json = JSON.stringify(result)
        res.writeHead(200, stream).write(frame(json.slice(0, 7)))
        if (who === 'analyst' && minutes === 20) await delay(serverRun ? 630000 : 750)
        res.end(frame(json.slice(7), true))
      })().catch((e) => {
        error = e
        res.destroy()
      }),
  )
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    await withWorker(
      dir,
      home,
      async (api) => {
        const s = await api('state')
        assert.equal(s.history.length + s.keys.length, 0)
        root = s.projects[0].root
        assert.equal(root, join(home, 'projects', '我的工作区'))
        const project = s.projectId
        await api('memory', {
          project,
          version: 0,
          edit: { action: 'brief', text: 'shared-clock-' + minutes },
        })
        await api('memory', {
          project,
          version: 1,
          edit: { action: 'create', kind: 'term', text: 'do-not-share-' + minutes, manual: true },
        })
        await api('model', {
          profile: {
            ...s.profiles[0],
            id: model,
            model: 'clock-local',
            provider: 'ollama',
            localPort: server.address().port,
          },
        })
        for (let n = 0; n < 100; n++) {
          if ((await api('state')).status[model] === '本地模型可用') break
          await delay(100)
        }
        const spec = {
          goal: 'Check the model deadline and write two plain clock outputs',
          mode: 'guided',
          parallel: 2,
          budget: 0,
          calls: 5,
          allowFiles: true,
          workers: ['developer', 'analyst'],
          includeAll: true,
          useMemory: true,
          memoryIds: ['brief'],
          localOnly: true,
          selected: [],
          folder: '',
          ...(minutes === 4 ? {} : { timeoutMinutes: minutes }),
        }
        const { digest } = await api('previewShared', { project, spec })
        runId = await api('start', {
          spec,
          project,
          models: [model],
          consent: false,
          sharedDigest: digest,
        })
        let last = ''
        for (;;) {
          if (error) throw error
          const first = Date.now()
          const main = await api('state')
          const monitor = await api('state', undefined, true)
          peak = Math.max(peak, Date.now() - first)
          views++
          assert.ok(!('journal' in main.run))
          assert.ok(!JSON.stringify([main, monitor]).includes(fragment))
          const partial = (s) =>
            s.run.events.some(
              (e) => e.to === 'developer' && e.route?.receivedBytes === Buffer.byteLength(fragment),
            )
          if (partial(main) && partial(monitor)) sawProgress = true
          assert.equal(main.run.id, runId)
          assert.deepEqual(monitor.projects, [])
          assert.deepEqual(monitor.run.changes, [])
          assert.ok(!/do-not-share-|shared-clock-|journal/.test(JSON.stringify(monitor)))
          const token =
            main.run.stage + '/' + main.run.calls + '/' + main.run.events.filter((e) => e.charge).length
          if (last !== token) {
            log(minutes, token)
            last = token
          }
          assert.ok(!['failed', 'stopped', 'interrupted'].includes(main.run.stage), main.run.error)
          if (!main.busy && main.run.stage === 'approval') {
            const events = main.run.events
            assert.equal(main.run.calls, 5)
            assert.ok(closed)
            assert.equal(sawProgress, minutes !== 10)
            assert.ok(events.every((e) => e.route?.receivedBytes == null))
            assert.equal(main.run.reserved, 0)
            assert.equal(main.run.spec.timeoutMinutes ?? 4, minutes)
            const records = events.filter((e) => e.charge)
            assert.equal(records.length, 5)
            assert.equal(records.filter((e) => e.charge.ok).length, 4)
            assert.ok(records.every((e) => e.charge.billing === 'local'))
            assert.ok(
              events.filter((e) => e.kind === 'message').every((e) => e.exchange && e.sourceCall),
            )
            assert.equal(events.filter((e) => e.route?.retry === 1 && e.to === 'developer').length, 1)
            const timeout = records.find((e) => !e.charge.ok)
            assert.equal(timeout.from, 'developer')
            receipt = timeout.charge.ms
            early = records.find((e) => e.from === 'analyst').charge.ms
            if (serverRun) {
              assert.ok(receipt >= minutes * 60000 - 250 && receipt < minutes * 60000 + 30000)
              assert.ok(events.some((e) => e.kind === 'issue' && e.text.includes('请求超时')))
              if (minutes === 20) assert.ok(early >= 629990)
            }
            assert.deepEqual(counts, { leader: 1, developer: 2, analyst: 1, reviewer: 1 })
            assert.deepEqual(await readdir(root), [])
            assert.deepEqual(monitor.run.events, main.run.events)
            await api('approve', { runId, accept: true })
            assert.equal(await readFile(join(root, 'retry.txt'), 'utf8'), 'ok-' + minutes)
            assert.equal(await readFile(join(root, 'timer.txt'), 'utf8'), 'clock-' + minutes)
            break
          }
          if (serverRun && Date.now() - began > minutes * 60000 + 120000) throw Error('late task')
          await delay(serverRun ? 4000 : 100)
        }
      },
      { timeout: serverRun ? minutes * 60000 + 165000 : 90000 },
    )
    await withWorker(dir, home, async (api) => {
      const s = await api('state')
      assert.equal(s.run.stage, 'done')
      assert.equal(s.run.id, runId)
      assert.equal(s.run.calls, 5)
      assert.equal(s.projects[0].notes[0].text, 'do-not-share-' + minutes)
      assert.ok(!JSON.stringify(s).includes(fragment))
      assert.deepEqual(counts, { leader: 1, developer: 2, analyst: 1, reviewer: 1 })
    })
    const result = {
      minutes,
      realTime: serverRun,
      counts,
      firstAttemptMs: receipt,
      partialByteCountVisible: sawProgress,
      successfulConcurrentMs: early,
      snapshotPairs: views,
      maxPairMs: peak,
      approvedFiles: 2,
      reopened: true,
      manualNotePrivate: true,
    }

    log(minutes, 'PASSED', JSON.stringify(result))
  } finally {
    server.closeAllConnections()
    server.close()
  }
}
try {
  const jobs = await Promise.allSettled([4, 10, 20].map(check))
  for (const j of jobs)
    if (j.status === 'rejected') {
      console.error(j.reason)
      process.exitCode = 1
    }
} finally {
  if (dirname(qa) === resolve(tmpdir())) await rm(qa, { recursive: true, force: true, maxRetries: 4 })
}
