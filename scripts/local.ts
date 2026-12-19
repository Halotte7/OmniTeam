import { randomUUID } from 'node:crypto'
import { mkdtempSync, realpathSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Engine, approve } from '../src/core/engine'
import { defaultProfile, defaults } from '../src/shared'
import { providers } from '../src/providers'
import { totals } from '../src/core/router'
import assert from 'node:assert/strict'

async function run() {
  const model = process.argv[2]
  if (!model) throw Error('Specify an installed local model, e.g. npm run local -- qwen2.5:1.5b')
  const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'omni-local-')))
  try {
    const project = { id: 'test', name: 'Local automation', root: folder, memory: '' }
    const profile = { ...defaultProfile(randomUUID(), 'ollama'), model }
    const mixed = process.argv.includes('--codex-review')
    if (mixed && !process.argv.includes('--confirm-subscription'))
      throw Error('Explicit subscription consent required')
    const reviewer = { ...defaultProfile(randomUUID()), skills: ['review' as const] }
    const roles = defaults.map((r) => ({
      ...r,
      pin: r.id === 'reviewer' && mixed ? reviewer.id : profile.id,
    }))
    const invoke = providers(async () => undefined)
    let n = 0
    const engine = new Engine({
      project,
      base: join(folder, '.history'),
      roles,
      profiles: mixed ? [profile, reviewer] : [profile],
      spec: {
        goal: 'Assign a single Developer to create a UTF-8 plain text file greeting.txt containing only the following 14 characters, without quotes or punctuation. No other files. Exact content follows.\nHello OmniTeam',
        parallel: 2,
        budget: 0,
        calls: 8,
        selected: [],
        folder: '',
        mode: 'guided',
        allowFiles: true,
        useMemory: false,
      },
      stats: {},
      invoke: async (...args) => {
        const result = await invoke(...args)
        if (process.env.SHOW_TEST_RECEIPTS === '1') console.log(result.text.slice(0, 900))
        return result
      },
      save: (r) => {
        for (const e of r.events.slice(n)) console.log(e.kind, e.from, e.to, e.text.slice(0, 150))
        n = r.events.length
      },
    })
    const result = await engine.start()
    console.log(result.stage, result.calls, totals(result))
    assert.equal(result.stage, 'approval', result.error)
    assert.ok(!existsSync(join(folder, 'greeting.txt')))
    assert.deepEqual(
      result.changes.map((c) => c.path),
      ['greeting.txt'],
    )
    assert.equal(result.changes[0].content.trim(), 'Hello OmniTeam')
    assert.equal(totals(result).api, 0)
    assert.equal(totals(result).subscription > 0, mixed)
    const receipts = result.events.filter((e) => e.charge)
    assert.equal(receipts.at(-1)?.from, 'reviewer')
    assert.equal(receipts.at(-1)?.charge?.modelId, mixed ? reviewer.id : profile.id)
    assert.ok(receipts.some((e) => e.from === 'developer' && e.charge?.billing === 'local'))
    approve(result, project, true)
    assert.equal(readFileSync(join(folder, 'greeting.txt'), 'utf8'), result.changes[0].content)
    console.log(mixed ? 'MIXED OK' : 'LOCAL OK')
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 })
  }
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
