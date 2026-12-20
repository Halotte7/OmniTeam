// Public examples only. Do not use with a real workspace. The selected
// exchange fields include the goal, model answers and approved file content.
// Inspect these fields and every screenshot before sharing the result.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

export function evidence(dir) {
  const read = (name) => JSON.parse(readFileSync(join(dir, name), 'utf8'))
  const iso = (ms) => new Date(ms).toISOString()
  const { scenario, goal, stage, calls: count, events, changes } = read('trace.json')
  const delivery = read('delivery.json')
  const {
    workerSHA256,
    uiSHA256,
    profile,
    budget,
    mode,
    manualWorkers,
    manualPair,
    manualAssignments,
    asked,
    answered,
    originalFileCount,
    approval,
    outputSHA256,
    completedLocal,
    completedSubscription,
  } = delivery
  assert.ok(['cross-checks', 'goal-only'].includes(scenario))
  assert.deepEqual(
    [stage, approval.source, budget, mode, originalFileCount],
    ['approval', 'approval', 0, 'guided', 0],
  )
  assert.deepEqual([manualWorkers, manualPair, manualAssignments], [false, false, false])
  assert.equal(changes.length, 1)
  const { path, content } = changes[0]
  assert.equal(path, 'meter.txt')
  assert.equal(createHash('sha256').update(content).digest('hex'), outputSHA256)
  const messages = events
    .filter((e) => e.exchange)
    .map(({ at, exchange, sourceCall, from, to, replyTo, round, revision, job, text }) => ({
      at: iso(at),
      exchange,
      sourceCall,
      from,
      to,
      replyTo,
      round,
      revision,
      job,
      text,
    }))
  const checks = events
    .filter((e) => e.kind === 'issue' && e.from === 'system' && e.text.startsWith('本机核验 · '))
    .map(({ at, text, to, revision }) => ({ at: iso(at), text, to, revision }))
  const calls = events
    .filter((e) => e.via)
    .map(({ at, via, to }, i) => {
      const { sequence, activity, model } = via
      assert.equal(sequence, i + 1)
      const { billing, ms, ok, input, output } = events.find(
        (e) => e.receipt?.sequence === sequence,
      ).receipt
      assert.ok(['local', 'subscription'].includes(billing))
      assert.match(
        model,
        billing === 'local'
          ? /^Ollama \/ [a-zA-Z0-9_:/.-]+(?: \(127\.0\.0\.1:\d+\))?$/
          : /^Codex CLI \/ ChatGPT$/,
      )
      return {
        sequence,
        role: to,
        activity,
        at: iso(at),
        model: model.replace(/ \(127\.0\.0\.1:\d+\)$/, ''),
        billing,
        ms,
        ok,
        inputTokens: input,
        outputTokens: output,
      }
    })
  assert.equal(calls.length, count)
  assert.equal(events.filter((e) => e.receipt).length, count)
  for (const m of messages) {
    const call = calls[m.sourceCall - 1]
    assert.ok(call?.ok && call.role === m.from)
    if (m.replyTo)
      assert.ok(messages.some((q) => q.sourceCall === m.replyTo && q.sourceCall < m.sourceCall))
  }
  assert.equal(messages.filter((m) => m.exchange === 'question').length, asked)
  assert.equal(messages.filter((m) => m.exchange === 'answer').length, answered)
  assert.equal(messages.at(-1).exchange, 'approval')
  assert.ok(iso(approval.at) >= messages.at(-1).at)
  assert.equal(calls.filter((c) => c.ok && c.billing === 'local').length, completedLocal)
  assert.equal(calls.filter((c) => c.ok && c.billing === 'subscription').length, completedSubscription)
  return {
    platform:
      'Windows desktop · Codex CLI' + (calls.some((c) => c.billing === 'local') ? ' + Ollama' : ''),
    scenario,
    goal,
    workerSHA256,
    uiSHA256,
    profile,
    budget,
    mode,
    manualWorkers,
    manualPair,
    manualAssignments,
    asked,
    answered,
    originalFileCount,
    approval: { at: iso(approval.at), source: approval.source },
    outputSHA256,
    completedLocal,
    completedSubscription,
    calls,
    messages,
    ...(checks.length ? { checks } : {}),
    output: { path, content },
  }
}
