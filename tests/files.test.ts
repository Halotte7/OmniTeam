import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  linkSync,
  symlinkSync,
  readFileSync,
  existsSync,
  realpathSync,
} from 'node:fs'
import {
  checkPath,
  checkDisk,
  checkText,
  applyChanges,
  inventory,
  snapshot,
  proposals,
  safeAuto,
} from '../src/core/files'
import { Workspace } from '../src/core/workspace'
function temp(t: any) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'omni-work-')))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 2 }))
  return dir
}
const c = { path: 'docs/说明.md', before: null, content: 'hello', author: 'a' }
test('preflight and post-delivery checks are read-only and distinguish edits, absence and occupied paths', (t) => {
  const root = temp(t)
  const old = { ...c, path: 'draft.txt', before: 'old', content: 'new\n' }
  const changes = [c, old]
  const states = (stage: 'approval' | 'done') =>
    checkDisk(root, changes, stage).files.map((f) => f.state)
  assert.deepEqual(states('approval'), ['ready', 'missing'])
  assert.ok(!existsSync(join(root, 'docs')))
  writeFileSync(join(root, old.path), 'old')
  assert.deepEqual(states('approval'), ['ready', 'ready'])
  const at = applyChanges(root, changes)
  assert.ok(at <= Date.now())
  assert.deepEqual(states('done'), ['verified', 'verified'])
  assert.deepEqual(states('approval'), ['occupied', 'changed'])
  rmSync(join(root, c.path))
  writeFileSync(join(root, old.path), 'new\r\n')
  assert.deepEqual(states('done'), ['missing', 'changed'])
  assert.equal(readFileSync(join(root, old.path), 'utf8'), 'new\r\n')
})
test('disk checks cannot expose file bodies or follow links', (t) => {
  const root = temp(t),
    outside = temp(t)
  writeFileSync(join(root, 'private.md'), 'password=longcredentialexample')
  symlinkSync(outside, join(root, 'link'), 'junction')
  const checks = [
    { ...c, path: 'private.md' },
    { ...c, path: 'link/x.txt' },
    { ...c, path: '../outside.txt' },
  ]
  const pre = checkDisk(root, checks, 'approval')
  assert.deepEqual(
    pre.files.map((x) => x.state),
    ['occupied', 'blocked', 'blocked'],
  )
  const check = checkDisk(root, checks, 'done')
  assert.deepEqual(
    check.files.map((x) => x.state),
    ['blocked', 'blocked', 'blocked'],
  )
  assert.ok(!JSON.stringify(check).includes('longcredentialexample'))
  assert.ok(!JSON.stringify(check).includes(outside))
})
test('Windows path and sensitive text boundaries', () => {
  for (const path of [
    '../x.md',
    '/etc/f.txt',
    'd:/x.txt',
    'a\\b.md',
    'dir/../../x.md',
    '.git/config',
    'x/.env.md',
    'a:foo.txt',
    'NUL.md',
    'x. /y.md',
    'secrets.txt',
    'x.exe',
    'dir//x.md',
    'foo~1/a.txt',
    'a/COM1.log',
  ])
    assert.throws(() => checkPath(path), path)
  assert.throws(() => checkText('api_key="testdummyvalue123456"'))
  assert.ok(safeAuto([c]))
  for (const path of [
    'AGENTS.md',
    'src/a.ts',
    'x/skill.md',
    'CMakeLists.txt',
    'x/requirements-dev.txt',
    'robots.txt',
    'constraints.txt',
    'skills.txt',
  ])
    assert.ok(!safeAuto([{ ...c, path }]))
  assert.ok(!safeAuto([{ ...c, content: '<script>' }]))
})
test('joint proposals validate before any replacement and never silently overwrite', (t) => {
  const root = temp(t)
  writeFileSync(join(root, 'a.txt'), 'before')
  writeFileSync(join(root, '.env'), 'blocked')
  const files = snapshot(root, ['a.txt'])
  assert.deepEqual(inventory(root).files, ['a.txt'])
  assert.throws(() => proposals(root, '', new Map(), [{ path: 'a.txt', content: 'x' }], 'a'))
  assert.throws(() => proposals(root, 'docs', files, [{ path: 'a.txt', content: 'x' }], 'a'))
  const approved = proposals(root, '', files, [c, { path: 'a.txt', content: 'after' }], 'a')
  writeFileSync(join(root, 'a.txt'), 'manual')
  assert.throws(() => applyChanges(root, approved))
  assert.equal(existsSync(join(root, c.path)), false)
  writeFileSync(join(root, 'a.txt'), 'before')
  applyChanges(root, approved)
  assert.equal(readFileSync(join(root, 'a.txt'), 'utf8'), 'after')
  assert.equal(readFileSync(join(root, c.path), 'utf8'), 'hello')
})
test('refuse hardlinks and parent junctions', (t) => {
  const root = temp(t),
    outside = temp(t)
  writeFileSync(join(outside, 'x.txt'), 'keep')
  linkSync(join(outside, 'x.txt'), join(root, 'b.txt'))
  symlinkSync(outside, join(root, 'd'), 'junction')
  assert.throws(() => snapshot(root, ['b.txt']))
  assert.throws(() => snapshot(root, ['d/x.txt']))
  assert.throws(() => applyChanges(root, [{ ...c, path: 'd/new.txt' }]))
  assert.equal(existsSync(join(outside, 'new.txt')), false)
})
test('private Git worktrees retain competing drafts and independent base', async (t) => {
  const base = temp(t)
  const ws = await Workspace.create(base, 'test', new Map([['a.txt', 'base']]))
  assert.equal(ws.versioned, true)
  const [a, b] = await Promise.all([
    ws.draft([{ path: 'a.txt', content: 'one' }]),
    ws.draft([{ path: 'a.txt', content: 'two' }]),
  ])
  assert.notEqual(a, b)
  assert.equal(readFileSync(join(ws.root, 'snapshot', 'a.txt'), 'utf8'), 'base')
  assert.match((await ws.finish([c]))!, /^[0-9a-f]{40,64}$/)
})
test('without Git an isolated directory can still deliver', async (t) => {
  const ws = await Workspace.create(temp(t), 'test', new Map(), false)
  assert.equal(ws.versioned, false)
  await ws.draft([c])
  await ws.finish([c])
  assert.equal(readFileSync(join(ws.root, 'snapshot', c.path), 'utf8'), 'hello')
})

test('an interrupted Git snapshot releases control and refuses further delivery', async (t) => {
  const controller = new AbortController()
  const base = temp(t)
  const ws = await Workspace.create(base, 'cancel', new Map(), true, controller.signal)
  const work = ws.draft([c])
  controller.abort()
  await assert.rejects(work, { name: 'AbortError' })
  await assert.rejects(ws.finish([c]), { name: 'AbortError' })
  assert.ok(!existsSync(join(ws.root, 'snapshot', c.path)))
  await assert.rejects(Workspace.create(base, 'cancel-next', new Map(), true, controller.signal), {
    name: 'AbortError',
  })
  assert.equal(existsSync(join(base, 'cancel-next')), false)
})

test('resumed private worktrees fit a long Windows user directory and long proposal paths', async (t) => {
  const tmp = temp(t)
  const base = join(tmp, 'n'.repeat(Math.max(1, 95 - tmp.length - 1)))
  const ws = await Workspace.create(
    base,
    'd95c2ddb-09f1-4eb6-ad07-fe8410230704',
    new Map(),
    true,
    undefined,
    true,
  )
  assert.equal(ws.versioned, true)
  const file = { path: 'reports/' + 'section'.repeat(20) + '.md', content: 'long file' }
  assert.match((await ws.draft([file]))!, /^[a-f0-9]{40,64}$/)
  assert.ok(await ws.finish([file]))
  assert.equal(readFileSync(join(ws.root, 'snapshot', file.path), 'utf8'), file.content)
})
test(
  'a Windows profile exceeding the metadata limit keeps independent drafts without Git',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const base = join(temp(t), 'n'.repeat(124))
    const ws = await Workspace.create(base, 'nested', new Map(), true, undefined, true)
    assert.equal(ws.versioned, false)
    await ws.draft([c])
    await ws.finish([c])
    assert.equal(readFileSync(join(ws.root, 'snapshot', c.path), 'utf8'), 'hello')
  },
)
