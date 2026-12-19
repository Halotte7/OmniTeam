import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtempSync, rmSync } from 'node:fs'
import { Store } from '../src/core/store'
import type { Run } from '../src/shared'
test('SQLite recovers active runs without replay and keeps approvals separate', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'omni-db-')),
    file = join(dir, 'test.db')
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  let s = new Store(file)
  const r = {
    id: 'a',
    projectId: 'p',
    created: 1,
    paused: true,
    stage: 'working',
    spec: { goal: '中文' },
    jobs: [],
  } as unknown as Run
  s.saveRun(r)
  s.saveRun({ ...r, id: 'b', stage: 'approval', created: 2 })
  s.put('x', 1)
  s.setKey('k', Buffer.from('ciphertext'))
  assert.throws(() =>
    s.atomic(() => {
      s.put('x', 2)
      throw Error('rollback')
    }),
  )
  s.close()
  s = new Store(file)
  assert.equal(s.get('x', 0), 1)
  assert.equal(s.key('k')?.toString(), 'ciphertext')
  assert.equal(s.run('a')?.stage, 'interrupted')
  assert.equal(s.run('b')?.stage, 'approval')
  assert.equal(s.history('p')[0].spec.goal, '中文')
  s.saveRun({
    ...r,
    id: 'other',
    stage: 'done',
    projectId: 'another',
    result: 'No shared project',
    created: 2,
  })
  s.saveRun({
    ...r,
    id: 'b',
    stage: 'approval',
    result: 'Specific Delivery',
    spec: { ...r.spec, reference: { runId: 'x', text: 'Private link' } },
  })
  assert.deepEqual(
    s.history('p', 'DELIVERY', 'approval').map((x) => x.id),
    ['b'],
  )
  assert.equal(s.history('p', 'shared project').length, 0)
  assert.equal(s.history('p', '%').length, 0)
  assert.deepEqual(
    s.history('p', '', 'failed').map((x) => x.id),
    ['a'],
  )
  assert.deepEqual(s.history('p', '中文')[0].spec, { goal: '中文' })
  s.removeRun('a')
  s.setKey('k')
  assert.deepEqual(s.keys(), [])
  assert.equal(s.history('p').length, 1)
  s.close()
})
