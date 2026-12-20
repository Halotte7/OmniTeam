// Kill only disposable worker processes created here. No existing app profile,
// network account or API budget is used. The HTTP fixture holds a request open
// until each kill so this exercise doesn't depend on a lucky timing window.
import { withWorker } from './upgrade-data.mjs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { readFile, readdir, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

const dir = resolve(process.env.OMNI_VERIFY_DIR || 'release/debug')
const home = await mkdtemp(join(tmpdir(), 'omni-restart-'))
const trace = []
const server = createServer(async (req, res) => {
  if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'fixture' }] }))
  if (req.url === '/api/show') return res.end(JSON.stringify({ details: { family: 'fixture' } }))
  if (req.url !== '/api/chat') return res.writeHead(404).end()
  let text = ''
  req.setEncoding('utf8')
  for await (const part of req) text += part
  const prompt = JSON.parse(text).messages.at(-1).content
  assert.ok(prompt.includes('selected note') && !prompt.includes('private fact'))
  assert.match(prompt, /checked input/)
  const sender = prompt.match(/^You are .+?\((\w+)\)/)?.[1]
  trace.push(sender)
  if ([3, 5].includes(trace.length)) return
  const result = {
    leader: {
      strategy: 'split',
      jobs: [
        { id: 'a', role: 'developer', task: 'first', deps: [], level: 1 },
        { id: 'b', role: 'analyst', task: 'second', deps: ['a'], level: 2 },
      ],
    },
    developer: { message: 'summary one', files: [{ path: 'a.txt', content: 'draft one' }] },
    analyst: { message: 'summary two', files: [{ path: 'b.txt', content: 'draft two' }] },
    reviewer: {
      approved: true,
      feedback: 'reviewed both',
      delivery: 'delivered',
      memory: 'accepted fact',
    },
  }[sender]
  assert.ok(result)
  if (['analyst', 'reviewer'].includes(sender)) assert.match(prompt, /draft one/)
  if (sender === 'reviewer') assert.match(prompt, /draft two/)
  res.end(
    JSON.stringify({
      message: { content: JSON.stringify(result) },
      prompt_eval_count: 21,
      eval_count: 12,
    }),
  )
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const waitState = async (api, predicate) => {
  for (let n = 0; n < 400; ++n) {
    const s = await api('state')
    if (s.run?.stage === 'failed') throw Error(s.run.error)
    assert.ok(!s.run || !('journal' in s.run))
    if (predicate(s)) return s
    await delay(35)
  }
  throw Error('Timeout at ' + trace.join(','))
}

try {
  const model = randomUUID()
  let root, runId, project
  const loaded = (api) => waitState(api, (s) => s.status[model] === '本地模型可用')
  await withWorker(
    dir,
    home,
    async (api) => {
      const s = await api('state')
      assert.equal(s.history.length + s.keys.length, 0)
      project = s.projectId
      root = s.projects[0].root
      assert.equal(root, join(home, 'projects', '我的工作区'))
      await writeFile(join(root, 'record.md'), 'checked input')
      await api('memory', { project, version: 0, edit: { action: 'brief', text: 'selected note' } })
      await api('memory', {
        project,
        version: 1,
        edit: { action: 'create', kind: 'term', text: 'private fact' },
      })
      await api('model', {
        profile: {
          ...s.profiles[0],
          provider: 'ollama',
          id: model,
          model: 'fixture',
          localPort: server.address().port,
        },
      })
      await loaded(api)
      const spec = {
        goal: 'isolation test',
        selected: ['record.md'],
        folder: '',
        budget: 0,
        calls: 9,
        parallel: 2,
        mode: 'auto',
        allowFiles: true,
        localOnly: true,
        useMemory: true,
        memoryIds: ['brief'],
        workers: ['developer', 'analyst'],
        includeAll: true,
      }
      const preview = await api('previewShared', { project, spec })
      assert.equal(preview.memory, 'selected note')
      runId = await api('start', {
        project,
        spec,
        models: [model],
        consent: false,
        sharedDigest: preview.digest,
      })
      const state = await waitState(api, (s) => trace.length === 3 && s.run.stage === 'working')
      assert.equal(state.run.jobs[0].state, 'done')
      await api('pause')
      assert.ok((await api('state')).run.paused)
    },
    { crash: true },
  )
  for (const n of [3, 5]) {
    await withWorker(
      dir,
      home,
      async (api) => {
        const s = await loaded(api)
        assert.equal(s.run.id, runId)
        assert.equal(s.run.stage, 'interrupted')
        assert.equal(s.busy || s.run.paused, false)
        assert.equal(s.run.calls, n)
        assert.equal(s.run.recovery.saved, n === 3 ? 2 : 3)
        assert.equal(s.run.recovery.finishedJobs, n === 3 ? 1 : 2)
        assert.deepEqual(await readdir(root), ['record.md'])
        const panel = await api('state', undefined, true)
        for (const privateValue of [
          'draft one',
          'checked input',
          'selected note',
          'private fact',
          'journal',
        ])
          assert.ok(!JSON.stringify(panel).includes(privateValue))
        for (const op of ['recover', 'previewRecovery', 'memory'])
          await assert.rejects(api(op, { runId }, true), /无此权限/)
        const p = await api('previewRecovery', { runId })
        assert.equal(p.savedFiles.length, n === 3 ? 1 : 2)
        const confirm = { runId, digest: p.digest, consent: true }
        await assert.rejects(api('recover', { runId, digest: p.digest }), /授权/)
        await assert.rejects(api('recover', { ...confirm, digest: '0'.repeat(64) }), /变化/)
        if (n === 3) {
          await writeFile(join(root, 'record.md'), 'changed')
          await assert.rejects(api('recover', confirm), /变化/)
          await writeFile(join(root, 'record.md'), 'checked input')
        }
        await delay(240)
        assert.equal(trace.length, n)
        assert.equal(await api('recover', confirm), runId)
        await assert.rejects(api('recover', confirm))
        if (n === 3) await waitState(api, (s) => trace.length === 5 && s.run.stage === 'reviewing')
        else {
          const result = await waitState(api, (s) => !s.busy && s.run.stage === 'approval')
          assert.equal(result.run.calls, 6)
          assert.equal(result.run.restarts, 2)
          assert.equal(result.run.events.filter((e) => e.route?.lost).length, 2)
          assert.deepEqual(
            result.run.events.filter((e) => e.exchange).map((e) => e.exchange),
            ['strategy', 'assignment', 'assignment', 'handoff', 'handoff', 'approval'],
          )
        }
      },
      { crash: true },
    )
  }
  await withWorker(dir, home, async (api) => {
    const state = await api('state')
    assert.equal(state.run.stage, 'approval')
    assert.deepEqual(await readdir(root), ['record.md'])
    await api('approve', { runId, accept: true })
    assert.equal(await readFile(join(root, 'a.txt'), 'utf8'), 'draft one')
    assert.equal(await readFile(join(root, 'b.txt'), 'utf8'), 'draft two')
    assert.equal((await api('state')).run.stage, 'done')
    await api('memory', {
      project,
      version: 2,
      edit: { action: 'create', kind: 'fact', text: 'accepted fact', source: runId },
    })
    await api('new', 'Another')
    const other = await api('state')
    assert.doesNotMatch(JSON.stringify(other), /private fact|selected note|accepted fact/)
    await assert.rejects(
      api('memory', { project, version: 3, edit: { action: 'brief', text: 'wrong' } }),
      /项目/,
    )
    await api('switch', project)
    assert.equal((await api('state')).projects.find((p) => p.id === project).notes[0].source, runId)
  })
  assert.deepEqual(trace, ['leader', 'developer', 'analyst', 'analyst', 'reviewer', 'reviewer'])
  console.log(
    'OK 3 worker crashes, no automatic replay, 2 confirmed recoveries, same run and call cap, 2 approved files, isolated notes',
  )
} finally {
  server.closeAllConnections()
  server.close()
  if (dirname(home) === resolve(tmpdir()))
    await rm(home, { recursive: true, force: true, maxRetries: 4 })
}
