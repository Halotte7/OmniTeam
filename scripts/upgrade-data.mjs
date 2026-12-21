import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

// Exercise the actual bundled workers on each side of an in-place upgrade.
// Only the disposable Ollama endpoint is a fixture. No user profile is opened.
export async function withWorker(dir, home, fn, { crash = false, timeout = 40000 } = {}) {
  const proc = spawn(
    join(dir, 'runtime', 'node.exe'),
    ['--no-warnings', join(dir, 'worker.cjs'), home, ''],
    {
      windowsHide: true,
      timeout,
      cwd: dir,
      stdio: ['pipe', 'pipe', 'ignore'],
      env: {
        SystemRoot: process.env.SystemRoot,
        PATH: join(process.env.SystemRoot, 'System32'),
        USERPROFILE: home,
        HOME: home,
        TEMP: home,
        TMP: home,
        LOCALAPPDATA: home,
        APPDATA: home,
        CODEX_HOME: join(home, 'unused-codex'),
      },
    },
  )
  const exited = once(proc, 'exit')
  const input = createInterface({ input: proc.stdout, crlfDelay: Infinity })[Symbol.asyncIterator]()
  proc.stdin.on('error', () => {})
  let seq = 0
  async function waitFor(cmd) {
    for (;;) {
      const row = await input.next()
      if (row.done) throw Error('Worker exited before ' + cmd)
      const msg = JSON.parse(row.value)
      if (msg.cmd === cmd) return msg
      if (msg.cmd !== 'refresh') throw Error('Unexpected worker event: ' + msg.cmd)
    }
  }
  const api = async (op, data, panel = false) => {
    proc.stdin.write(JSON.stringify({ cmd: 'ui', panel, request: { op, data, seq: ++seq } }) + '\n')
    const msg = await waitFor('response')
    assert.equal(msg.seq, seq)
    assert.ok(msg.ok, msg.error)
    return msg.value
  }
  try {
    await waitFor('ready')
    return await fn(api)
  } finally {
    if (crash) assert.ok(proc.kill('SIGKILL'))
    else if (proc.exitCode == null) proc.stdin.end('{"cmd":"exit"}\n')
    const [code, signal] = await exited
    if (crash) assert.ok(signal || code !== 0)
    else assert.equal(code, 0)
  }
}

export async function seedUpgrade(dir, home, from) {
  let count = 0
  const local = createServer(async (req, res) => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'test-model' }] }))
    if (req.url === '/api/show') return res.end(JSON.stringify({ details: { family: 'test' } }))
    for await (const _ of req) {
    }
    const responses = [
      {
        strategy: 'Test upgrade',
        jobs: [{ id: 'a', role: 'developer', task: 'Draft exactly one file', deps: [], level: 1 }],
      },
      { message: 'Prepared fixture', files: [{ path: 'upgrade.txt', content: 'Before upgrade' }] },
      { approved: true, feedback: 'Reviewed fixture', delivery: 'Upgrade proposal', memory: '' },
    ]
    res.end(
      JSON.stringify({
        message: { content: JSON.stringify(responses[count++]) },
        prompt_eval_count: 40,
        eval_count: 20,
      }),
    )
  })
  local.listen(0, '127.0.0.1')
  await once(local, 'listening')
  try {
    return await withWorker(dir, home, async (api) => {
      const s = await api('state')
      assert.deepEqual([s.projects.length, s.history.length, s.keys.length], [1, 0, 0])
      assert.equal(s.projects[0].root, join(home, 'projects', '我的工作区'))
      await api('appearance', 'dark')
      await api(
        'memory',
        from === '0.2.0' || from === '0.3.0'
          ? 'Upgrade fixture'
          : { project: s.projectId, version: 0, edit: { action: 'brief', text: 'Upgrade fixture' } },
      )
      const id = randomUUID()
      await api('model', {
        profile: {
          ...s.profiles[0],
          id,
          provider: 'ollama',
          model: 'test-model',
          localPort: local.address().port,
        },
      })
      for (let n = 0; n < 60; n++) {
        if ((await api('state')).status[id] === '本地模型可用') break
        await delay(100)
      }
      const request = {
        project: s.projectId,
        models: [id],
        consent: false,
        spec: {
          goal: 'Keep pending through upgrade',
          mode: 'guided',
          workers: ['developer'],
          calls: 3,
          parallel: 1,
          selected: [],
          useMemory: false,
          allowFiles: true,
          localOnly: true,
          budget: 0,
          folder: '',
        },
      }
      if (from !== '0.2.0') {
        const { project, spec } = request
        const preview = await api('previewShared', { project, spec })
        assert.match(preview.digest, /^[a-f0-9]{64}$/)
        request.sharedDigest = preview.digest
      }
      const runId = await api('start', request)
      for (let n = 0; n < 120; n++) {
        const state = await api('state')
        if (!state.busy) {
          assert.equal(state.run.stage, 'approval', state.run.error)
          assert.equal(count, 3)
          assert.deepEqual(await readdir(s.projects[0].root), [])
          return { runId, projectId: s.projectId, modelId: id, root: s.projects[0].root }
        }
        await delay(100)
      }
      throw Error('No pending upgrade proposal')
    })
  } finally {
    local.closeAllConnections()
    local.close()
  }
}

export async function inspectUpgrade(dir, home, seed) {
  await withWorker(dir, home, async (api) => {
    const { runId, projectId, modelId, root } = seed
    const state = await api('state')
    assert.equal(state.theme, 'dark')
    assert.equal(state.projects[0].memory, 'Upgrade fixture')
    assert.equal(state.projectId, projectId)
    assert.ok(state.profiles.some((p) => p.id === modelId))
    assert.equal(state.run.id, runId)
    assert.equal(state.run.stage, 'approval')
    assert.equal(state.run.delivery, undefined)
    assert.equal(state.run.calls, 3)
    assert.deepEqual(await readdir(root), [])
    assert.equal((await api('checkDisk', runId)).files[0].state, 'ready')
    await api('approve', { runId, accept: true })
    assert.equal((await api('state')).run.delivery.source, 'approval')
    assert.equal((await api('checkDisk', runId)).files[0].state, 'verified')
    assert.equal(await readFile(join(root, 'upgrade.txt'), 'utf8'), 'Before upgrade')
  })
}

// Deliberately terminate a 0.4 worker after it receives the peer's reply.
// Keep the same ephemeral endpoint and project across the in-place upgrade.
export async function carryDialogue(dir, home, upgradeNow) {
  const trace = []
  const endpoint = createServer(async (req, res) => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'vanilla' }] }))
    if (req.url === '/api/show') return res.end(JSON.stringify({ details: { family: 'test' } }))
    if (req.url !== '/api/chat') return res.writeHead(404).end()
    let text = ''
    req.setEncoding('utf8')
    for await (const part of req) text += part
    const prompt = JSON.parse(text).messages.at(-1).content
    const caller = prompt.match(/^You are .+?\((\w+)\)/)[1]
    trace.push(caller)
    if (trace.length === 4) return
    if (trace.length === 5) {
      assert.match(prompt, /calibrated at noon/)
      assert.doesNotMatch(prompt, /You may finish directly/)
    }
    const rows = [
      {
        strategy: 'Inspect units',
        jobs: [{ id: 'a', role: 'developer', task: 'Read the meter', level: 1 }],
      },
      { message: 'Need the time', ask: { to: 'analyst', question: 'When was calibration?' } },
      { message: 'Meter calibrated at noon' },
      null,
      { message: 'Confirmed noon' },
      { approved: true, feedback: 'Checked the hour', delivery: 'Noon' },
    ]
    res.end(
      JSON.stringify({
        message: { content: JSON.stringify(rows[trace.length - 1]) },
        prompt_eval_count: 44,
        eval_count: 7,
      }),
    )
  })
  endpoint.listen(0, '127.0.0.1')
  await once(endpoint, 'listening')
  const model = randomUUID()
  const wait = async (api, condition) => {
    for (let n = 0; n < 340; n++) {
      const state = await api('state')
      if (state.run?.stage === 'failed') throw Error(state.run.error)
      if (condition(state)) return state
      await delay(40)
    }
    throw Error('Legacy migration timed out after ' + trace)
  }
  const loaded = (s) => s.status[model] === '本地模型可用'
  try {
    let runId
    await withWorker(
      dir,
      home,
      async (api) => {
        const s = await api('state')
        assert.equal(s.history.length, 0)
        await api('model', {
          profile: {
            ...s.profiles[0],
            provider: 'ollama',
            model: 'vanilla',
            id: model,
            localPort: endpoint.address().port,
          },
        })
        await wait(api, loaded)
        const request = {
          project: s.projectId,
          models: [model],
          consent: false,
          spec: {
            goal: 'Verify calibration time',
            mode: 'guided',
            workers: ['developer', 'analyst'],
            calls: 7,
            parallel: 1,
            selected: [],
            useMemory: false,
            allowFiles: false,
            localOnly: true,
            budget: 0,
            folder: '',
          },
        }
        const { digest } = await api('previewShared', { project: s.projectId, spec: request.spec })
        runId = await api('start', { ...request, sharedDigest: digest })
        const { run } = await wait(api, (s) => trace.length === 4 && s.run.calls === 4)
        assert.equal(run.events.filter((e) => e.exchange === 'answer').length, 1)
        assert.equal(run.spec.dialogueRounds, undefined)
      },
      { crash: true },
    )
    await upgradeNow()
    await withWorker(dir, home, async (api) => {
      const state = await wait(api, loaded)
      assert.equal(state.run.stage, 'interrupted')
      assert.equal(state.run.recovery.saved, 3)
      assert.equal(state.backlog, 1)
      const preview = await api('previewRecovery', { runId })
      assert.equal(trace.length, 4)
      await api('recover', { runId, consent: true, digest: preview.digest })
      const { run } = await wait(api, (s) => s.run.stage === 'done' && !s.busy)
      assert.equal(run.calls, 6)
      assert.equal(run.events.filter((e) => e.route?.lost).length, 1)
      assert.equal(run.events.filter((e) => e.exchange === 'question').length, 1)
      assert.equal(run.events.filter((e) => e.exchange === 'answer').length, 1)
      assert.equal(run.result, 'Noon')
      assert.deepEqual(trace, ['leader', 'developer', 'analyst', 'developer', 'developer', 'reviewer'])
    })
    console.log(
      'OK 0.4.0 interrupted peer consultation migrated with three prior replies, one lost dispatch and two new calls',
    )
  } finally {
    endpoint.closeAllConnections()
    endpoint.close()
  }
}
