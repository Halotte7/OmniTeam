import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { editMemory, selectedMemory } from '../src/core/memory'
import { type Project, type Run, shareableNotes } from '../src/shared'

const project: Project = { id: randomUUID(), root: 'x', name: 'Example', memory: 'Old notes' }
const source = randomUUID()
const fact = { action: 'create', kind: 'fact', text: 'Approved finding', source }
const run = { id: source, projectId: project.id, stage: 'done', memory: fact.text } as Run
function apply(p: Project, edit: object, sourceRun = run) {
  return editMemory(p, { project: p.id, version: p.memoryVersion ?? 0, edit }, () => sourceRun)
}
test('legacy notes are preserved and each run can share all, a subset, or no memory', () => {
  const a = apply(project, fact)
  const entry = a.notes![0]
  const b = apply(a, { action: 'create', kind: 'rule', text: 'No external references' })
  assert.equal(project.notes, undefined)
  assert.equal(a.memoryVersion, 1)
  assert.equal(b.notes!.length, 2)
  assert.equal(entry.source, source)
  assert.equal(
    selectedMemory(b, { useMemory: true }),
    'Old notes\n【约束】No external references\n【事实】Approved finding',
  )
  assert.equal(selectedMemory(b, { useMemory: true, memoryIds: [entry.id] }), '【事实】Approved finding')
  assert.equal(selectedMemory(b, { useMemory: true, memoryIds: ['brief'] }), project.memory)
  assert.equal(selectedMemory(b, { useMemory: true, memoryIds: [] }), '')
  assert.equal(selectedMemory(b, { useMemory: false, memoryIds: [entry.id] }), '')
  assert.throws(() => selectedMemory(b, { useMemory: true, memoryIds: [randomUUID()] }), /重新选择/)
})
test('edits retain provenance and archiving cuts off even an old explicit selection', () => {
  const a = apply(project, fact)
  const id = a.notes![0].id
  const edited = apply(a, { action: 'update', id, kind: 'decision', text: 'edited' })
  assert.equal(edited.notes![0].source, source)
  assert.equal(edited.notes![0].revised, true)
  assert.throws(() => apply(edited, { action: 'delete', id }), /归档/)
  const hidden = apply(edited, { action: 'archive', id, archived: true })
  assert.equal(shareableNotes(hidden).length, 1)
  assert.throws(() => selectedMemory(hidden, { useMemory: true, memoryIds: [id] }), /重新选择/)
  assert.equal(selectedMemory(hidden, { useMemory: true }), project.memory)
  const restored = apply(hidden, { action: 'archive', id, archived: false })
  assert.match(selectedMemory(restored, { useMemory: true }), /【决策】edited/)
  assert.equal(apply(hidden, { action: 'delete', id }).notes?.length, 0)
})
test('reject stale projects, versions, sensitive data and false claims of a completed review', () => {
  const p = apply(project, fact)
  for (const stale of [
    { project: p.id, version: 0 },
    { project: randomUUID(), version: 1 },
  ])
    assert.throws(() => editMemory(p, { ...stale, edit: fact }, () => run), /版本/)
  assert.throws(() => apply(p, fact), /相同/)
  assert.throws(() => apply(project, { action: 'brief', text: 'password=' + 'a'.repeat(30) }), /敏感/)
  for (const invalid of [
    { projectId: randomUUID() },
    { stage: 'approval' as const },
    { memory: 'Other content' },
  ])
    assert.throws(() => apply(project, fact, { ...run, ...invalid }), /原始建议/)
  assert.throws(
    () => editMemory(project, { project: project.id, version: 0, edit: fact }, () => undefined),
    /原始建议/,
  )
})
test('the sharing limit is checked after selection without silently cutting off an entry', () => {
  let p = project
  for (let i = 0; i < 5; i++)
    p = apply(p, { action: 'create', kind: 'term', text: i + 'x'.repeat(1999) })
  assert.throws(() => selectedMemory(p, { useMemory: true }), /10000/)
  assert.equal(selectedMemory(p, { useMemory: true, memoryIds: ['brief'] }), project.memory)
})

test('on-demand memory survives edits, is excluded by default and can be chosen explicitly', () => {
  const p = apply(project, { ...fact, manual: true })
  const { id } = p.notes![0]
  assert.equal(selectedMemory(p, { useMemory: true }), project.memory)
  assert.equal(selectedMemory(p, { useMemory: true, memoryIds: [id] }), '【事实】Approved finding')
  const edited = apply(p, { action: 'update', id, kind: 'rule', text: 'may be shared on request' })
  assert.equal(selectedMemory(edited, { useMemory: true }), project.memory)
  const ordinary = apply(edited, {
    action: 'update',
    id,
    kind: 'rule',
    text: 'can share',
    manual: false,
  })
  assert.match(selectedMemory(ordinary, { useMemory: true }), /can share/)
})
