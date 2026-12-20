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
      await api('memory', 'Upgrade fixture')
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
