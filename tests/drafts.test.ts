import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { RequestSpec } from '../src/shared'
import { Drafts } from '../src/ui/drafts'

const spec: RequestSpec = {
  goal: 'Draft',
  selected: ['doc.txt'],
  mode: 'auto',
  budget: 4,
  parallel: 2,
  calls: 10,
  folder: 'docs',
  allowFiles: true,
  useMemory: false,
  localOnly: true,
}
test('drafts stay per window and per project, without copying budget or autonomous write authority', () => {
  const a = new Drafts()
  const chosen = ['local']
  a.save('work', { spec, models: chosen })
  chosen.push('api')
  assert.deepEqual(a.read('work').draft, {
    spec: { ...spec, budget: 0, mode: 'guided' },
    models: ['local'],
  })
  assert.equal(spec.mode, 'auto')
  assert.equal(a.read('other').draft, undefined)
  assert.equal(new Drafts().read('work').draft, undefined)
  a.begin('work')
  a.begin('work')
  assert.equal(a.read('work').draft, undefined)
  assert.equal(a.restore('work')?.spec.goal, 'Draft')
  assert.equal(a.restore('work'), undefined)
  a.save('work', { spec: { ...spec, goal: '', selected: [] } })
  assert.equal(a.read('work').draft, undefined)
})
test('submitting follow-ups returns to the unfinished draft and deleting a source removes its excerpt', () => {
  const a = new Drafts()
  const reply = { spec: { ...spec, goal: '', selected: [], reference: { text: 'excerpt', runId: '1' } } }
  a.save('one', { spec })
  a.begin('one', reply)
  a.save('two', reply)
  a.sent('one')
  assert.equal(a.read('one').draft?.spec.goal, 'Draft')
  a.begin('one', reply)
  a.forgetSource('one', '1')
  assert.equal(a.read('one').draft, undefined)
  assert.equal(a.read('two').draft?.spec.reference?.text, 'excerpt')
  a.save('one', { spec: { ...reply.spec, goal: 'Continue' } })
  a.begin('one')
  a.forgetSource('one', '1')
  const restored = a.restore('one')
  assert.equal(restored?.spec.reference, undefined)
  assert.equal(restored?.spec.goal, 'Continue')
  a.sent('one')
  assert.equal(a.read('one').draft, undefined)
})
