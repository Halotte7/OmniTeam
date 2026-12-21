import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quickLaunch } from '../src/core/launch'
import { defaultProfile, requestSchema, services, type Provider } from '../src/shared'
const task = requestSchema.parse({
  goal: 'Only a draft',
  selected: [],
  allowFiles: true,
  mode: 'guided',
  folder: '',
  parallel: 3,
  calls: 12,
  useMemory: true,
  budget: 0,
})
const team = [defaultProfile('only')]
test('only explicit single-channel, guided or read-only work without shared material starts directly', () => {
  for (const provider of Object.keys(services) as Provider[]) {
    const allowed = ['codex', 'claudePlan', 'ollama'].includes(provider)
    assert.equal(quickLaunch(task, [defaultProfile('only', provider)], 0), allowed)
  }
  assert.equal(quickLaunch({ ...task, allowFiles: false, mode: 'auto' }, team, 0), true)
  for (const changes of [
    { selected: ['file'] },
    { mode: 'auto' as const },
    { reference: { runId: 'r', text: 'previous' } },
    { budget: 0.001 },
    { independentReview: true },
  ]) {
    assert.equal(quickLaunch({ ...task, ...changes }, team, 0), false)
  }
  assert.equal(quickLaunch(task, [...team, defaultProfile('other')], 0), false)
  assert.equal(quickLaunch(task, [], 0), false)
  assert.equal(quickLaunch(task, team, 1), false)
})
test('a nonempty worker preview overrides optimistic fast-path UI state', () => {
  const empty = { memory: '', files: [], digest: 'digest' }
  assert.equal(quickLaunch(task, team, 0, empty), true)
  assert.equal(quickLaunch(task, team, 0, { ...empty, memory: 'late addition' }), false)
  assert.equal(quickLaunch(task, team, 0, { ...empty, files: [{ path: 'a', content: 'b' }] }), false)
})
