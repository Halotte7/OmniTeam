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

test('project task list pages through ties, uses real pending work and previews only the requested result', (t) => {
  const store = new Store(':memory:')
  t.after(() => store.close())
  const run = {
    id: 'draft',
    projectId: 'one',
    stage: 'done',
    created: 99,
    result: 'Report 20%',
    changes: [{ path: 'notes.txt', content: 'do not expose' }],
    spec: { goal: '中文 & 文档', selected: ['secret.txt'], reference: { text: 'private' } },
    memory: 'private',
    events: [{ text: 'private' }],
  } as unknown as Run
  for (let i = 0; i < 104; i++) store.saveRun({ ...run, id: String(i) })
  store.saveRun({ ...run, id: 'waiting', stage: 'approval' })
  store.saveRun({ ...run, id: 'refused', stage: 'rejected' })
  store.saveRun({ ...run, id: 'other', projectId: 'two', stage: 'approval' })
  assert.deepEqual(
    store.history('one', '', 'pending').map((r) => r.id),
    ['waiting'],
  )
  const first = store.history('one', '20%', 'done')
  const rest = store.history('one', '20%', 'done', 100)
  assert.equal(first.length, 100)
  assert.deepEqual(
    rest.map((r) => r.id),
    ['3', '2', '1', '0'],
  )
  assert.equal(new Set([...first, ...rest].map((r) => r.id)).size, 104)
  assert.equal(first[0].files, 1)
  assert.equal(first[0].pending, false)
  assert.deepEqual(first[0].match, { inResult: true, before: 'Report ', text: '20%', after: '' })
  assert.equal(store.history('one')[0].match, undefined)
  assert.ok(!JSON.stringify(store.history('one')).includes('Report'))
  assert.deepEqual(store.history('one', '中文')[0].match, {
    inResult: false,
    before: '',
    text: '中文',
    after: ' & 文档',
  })
  assert.equal(store.history('one', 'report')[0].match?.text, 'Report')
  const long = '📌'.repeat(300)
  store.saveRun({ ...run, id: 'long', spec: { ...run.spec, goal: long + '核对' + long } })
  assert.deepEqual(store.history('one', '核对')[0].match, {
    inResult: false,
    before: '…' + '📌'.repeat(9),
    text: '核对',
    after: '📌'.repeat(48) + '…',
  })
  assert.equal(store.history('one', 'private').length, 0)
  assert.equal(store.preview('one', 'other'), undefined)
  assert.deepEqual(store.preview('one', 'waiting'), {
    id: 'waiting',
    stage: 'approval',
    goal: run.spec.goal,
    result: run.result,
  })
  assert.equal(store.backlogCount(), 2)
  store.removeRun('waiting')
  assert.equal(store.preview('one', 'waiting'), undefined)
  assert.deepEqual(store.history('one', '', 'pending'), [])
})
