import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { defaultProfile, defaults, requestSchema, services, type Provider } from '../src/shared'
import { Engine, approve } from '../src/core/engine'
import { callLog, overlapMs, totals } from '../src/core/router'
import { providers, type Invoke } from '../src/providers'
import { family } from '../src/core/team'

// Integration at the actual HTTP codec boundary. Inject transport, never a
// provider result. A failure must not touch the network or a real credential.
test('independent review across five API contracts with concurrent work, nested consultation and dependent handoff', async (t) => {
  const bindings: Record<string, Provider> = {
    leader: 'openai',
    developer: 'claude',
    analyst: 'gemini',
    researcher: 'deepseek',
    reviewer: 'qwen',
  }
  const profiles = Object.values(bindings).map((provider) => ({
    ...defaultProfile(randomUUID(), provider),
    model: 'fixture-' + provider,
    input: 1,
    output: 3,
  }))
  const secrets = new Map(profiles.map((p) => [p.id, 'test-' + randomUUID()]))
  const calls: string[] = []
  const usage = { input_tokens: 10, output_tokens: 5 }
  const invoke: Invoke = providers(
    async (id) => secrets.get(id),
    async (url, init) => {
      const profile = profiles.find((p) => url.startsWith(services[p.provider][3]))!
      assert.ok(profile)
      assert.equal(init.method, 'POST')
      assert.equal(init.redirect, 'error')
      const { provider } = profile
      const headers = new Headers(init.headers)
      assert.equal(headers.get('content-type'), 'application/json')
      assert.equal(headers.get('x-api-key'), provider === 'claude' ? secrets.get(profile.id) : null)
      assert.equal(headers.get('x-goog-api-key'), provider === 'gemini' ? secrets.get(profile.id) : null)
      assert.equal(
        headers.get('authorization'),
        ['claude', 'gemini'].includes(provider) ? null : 'Bearer ' + secrets.get(profile.id),
      )
      for (const [id, value] of secrets) {
        assert.ok(!String(init.body).includes(value) && !url.includes(value))
        if (id !== profile.id) assert.ok(!JSON.stringify(init.headers).includes(value))
      }
      const body = JSON.parse(String(init.body))
      const prompt = body.input ?? body.messages?.[0].content ?? body.contents?.[0].parts[0].text
      const who = prompt.match(/^You are .+?\((\w+)\)/)[1]
      assert.equal(bindings[who], provider)
      assert.match(prompt, /kWh/)
      assert.doesNotMatch(prompt, /private context/)
      calls.push(provider)
      const structured = (v: object) => JSON.stringify(v)
      if (provider === 'openai') {
        assert.equal(body.store, false)
        const plan = {
          strategy: 'parallel then compare',
          jobs: [
            { id: 'a', role: 'developer', task: 'make one file', deps: [], level: 2 },
            { id: 'b', role: 'analyst', task: 'check input', deps: [], level: 1 },
            { id: 'c', role: 'researcher', task: 'compare both', deps: ['a', 'b'], level: 1 },
          ],
        }
        return Response.json({
          output: [{ type: 'message', content: [{ type: 'output_text', text: structured(plan) }] }],
          usage,
        })
      }
      if (provider === 'claude') {
        const replied = prompt.includes('confirmed 7')
        const answer = replied
          ? { message: 'proposed reading', files: [{ path: 'readings.txt', content: '7 kWh' }] }
          : { message: 'clarify reading', ask: { to: 'researcher', question: 'What is the reading?' } }
        return Response.json({ content: [{ type: 'text', text: structured(answer) }], usage })
      }
      if (provider === 'gemini') {
        assert.equal(body.generationConfig.responseMimeType, 'application/json')
        if (prompt.includes('Answer the colleague')) {
          assert.match(prompt, /Does the reading fit the range/)
          assert.match(prompt, /What is the reading/)
          return Response.json({
            candidates: [{ content: { parts: [{ text: structured({ message: 'Fits 0 to 10' }) }] } }],
            usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
          })
        }
        await delay(38)
        return Response.json({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: 'discard this' },
                  { text: structured({ message: 'range confirmed' }) },
                ],
              },
            },
          ],
          usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4, thoughtsTokenCount: 1 },
        })
      }
      const chat = (answer: object) =>
        Response.json({
          choices: [{ message: { content: structured(answer) } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        })
      if (provider === 'deepseek') {
        if (prompt.includes('Answer the colleague')) {
          assert.match(prompt, /What is the reading/)
          if (!prompt.includes('Fits 0 to 10'))
            return chat({
              message: 'Check plausibility',
              ask: { to: 'analyst', question: 'Does the reading fit the range?' },
            })
          return chat({ message: 'confirmed 7' })
        }
        assert.match(prompt, /7 kWh/)
        assert.match(prompt, /range confirmed/)
        return chat({ message: 'compared both readings' })
      }
      assert.equal(provider, 'qwen')
      assert.match(prompt, /Fits 0 to 10/)
      assert.match(prompt, /compared both readings/)
      assert.match(prompt, /7 kWh/)
      return chat({ approved: true, feedback: 'correct reading', delivery: 'all three reports checked' })
    },
  )
  const dir = () => realpathSync.native(mkdtempSync(join(tmpdir(), 'omni-five-')))
  const base = dir(),
    root = dir()
  t.after(() => {
    for (const d of [base, root]) rmSync(d, { recursive: true, force: true, maxRetries: 3 })
  })
  const project = {
    id: randomUUID(),
    root,
    name: 'Interop',
    memory: 'private context',
    notes: [{ id: randomUUID(), kind: 'term' as const, text: 'kWh', updated: 1, archived: false }],
  }
  const spec = requestSchema.parse({
    goal: 'compare readings',
    allowFiles: true,
    selected: [],
    mode: 'guided',
    folder: '',
    parallel: 2,
    workers: ['developer', 'analyst', 'researcher'],
    assignments: Object.keys(bindings).map((role, i) => ({ role, model: profiles[i].id })),
    independentReview: true,
    includeAll: true,
    budget: 1,
    // Leave a pair of slots for the concurrently running analyst until it returns.
    calls: 11,
    dialogueRounds: 3,
    useMemory: true,
    memoryIds: [project.notes[0].id],
  })
  const engine = new Engine({
    profiles,
    spec,
    project,
    roles: defaults,
    base,
    git: false,
    save: () => {},
    stats: {},
    invoke,
  })
  const r = await engine.start()
  assert.equal(r.stage, 'approval', r.error)
  assert.equal(r.reviewerFamily, 'Qwen')
  assert.equal(calls.length, 9)
  assert.deepEqual(
    r.events.flatMap((e) => (e.round ? [e.round] : [])),
    [1, 2, 2, 1],
  )
  assert.deepEqual(new Set(calls), new Set(Object.values(bindings)))
  assert.equal(calls.at(-1), 'qwen')
  const log = callLog(r)
  assert.ok(overlapMs(log) > 0)
  assert.ok(log.every((c) => c.route?.family === family(bindings[c.role]) && c.charge?.ok))
  for (const e of r.events.filter((e) => e.exchange)) assert.equal(log[e.sourceCall! - 1]?.role, e.from)
  const t0 = totals(r)
  assert.deepEqual([t0.api, t0.subscription, t0.input, t0.output, t0.actual], [9, 0, 90, 45, undefined])
  assert.ok(Math.abs(t0.estimate - 0.000225) < 1e-8)
  assert.doesNotMatch(JSON.stringify(r), /discard this|private context/)
  assert.deepEqual(readdirSync(root), [])
  approve(r, project, true)
  assert.equal(readFileSync(join(root, 'readings.txt'), 'utf8'), '7 kWh')
})
