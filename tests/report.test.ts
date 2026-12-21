import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import {
  mkdtempSync,
  realpathSync,
  rmSync,
  readFileSync,
  readdirSync,
  symlinkSync,
  existsSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { previewReport, reportDirectory, saveReport, saveAnswer } from '../src/core/report'
import { summaryOnly, reportScope, type Run } from '../src/shared'
function home(t: TestContext) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'omni-export-')))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 2 }))
  return root
}
const sample = (): Run => ({
  id: 'hidden-run',
  projectId: 'hidden-project',
  created: 1,
  ended: 21,
  stage: 'done',
  paused: false,
  spec: {
    goal: 'private-goal',
    selected: ['private-source.md'],
    folder: 'private-folder',
    useMemory: true,
    calls: 6,
    budget: 1,
    mode: 'guided',
    parallel: 2,
    allowFiles: true,
    reference: { runId: 'parent', text: 'private-reference' },
  },
  events: [
    {
      at: 1,
      kind: 'route',
      from: 'system',
      to: 'customer-role',
      text: 'private-route',
      route: { sequence: 1, model: 'private-model', billing: 'api', level: 1, tier: 1, retry: 0 },
    },
    { at: 4, kind: 'message', from: 'customer-role', to: 'leader', text: 'private-message' },
    {
      at: 8,
      kind: 'usage',
      from: 'customer-role',
      to: 'system',
      text: 'private-reply-model',
      charge: {
        sequence: 1,
        billing: 'api',
        ok: true,
        ms: 7,
        reserved: 1,
        modelId: 'hidden-model-id',
        input: 130,
        output: 5,
      },
    },
    { at: 10, kind: 'issue', from: 'system', to: 'analyst', text: 'hidden-error' },
    { at: 12, kind: 'status', from: 'system', to: 'user', text: 'hidden-state' },
  ],
  jobs: [
    { id: 'hidden-job', task: 'hidden-task', role: 'customer-role', level: 1, deps: [], state: 'done' },
  ],
  changes: [
    {
      author: 'customer-role',
      path: 'private-path.txt',
      content: 'hidden-file-body',
      before: 'hidden-old-file',
    },
  ],
  result: 'private-answer',
  memory: 'hidden-memory',
  error: 'hidden-diagnostic',
  commit: 'hidden-commit',
  models: ['hidden-profile'],
  roles: [],
  calls: 1,
  reserved: 0,
  delivery: { at: 20, source: 'approval' },
})
test('default report contains usage without identifiers, free text or inferred charges', () => {
  const r = sample()
  const summary = previewReport(r, summaryOnly)
  assert.doesNotMatch(summary.text, /private-|hidden-|customer-role/)
  assert.match(summary.text, /输入 130/)
  assert.match(summary.text, /API 实际费用　未知/)
  assert.match(summary.text, /写入时已核对/)
  assert.equal(summary.hidden, 0)
  assert.deepEqual(previewReport(r, summaryOnly), summary)
  assert.throws(() => previewReport({ ...r, stage: 'working' }, summaryOnly))
  assert.throws(() => reportScope.parse({ ...summaryOnly, raw: true }))
})
test('free text is opt-in by section, dangerous controls and likely secrets are hidden', () => {
  const r = sample()
  const optional = {
    goal: 'private-goal',
    result: 'private-answer',
    messages: 'private-message',
    models: 'private-model',
    paths: 'private-path',
  }
  for (const [key, marker] of Object.entries(optional)) {
    const v = previewReport(r, { ...summaryOnly, [key]: true })
    for (const other of Object.values(optional)) assert.equal(v.text.includes(other), other === marker)
    assert.doesNotMatch(v.text, /hidden-|private-reference|private-source|customer-role/)
  }
  r.events[1].text = 'Bearer ' + 'example'.repeat(4)
  r.result = 'literal <img> \u202e file\nnot a heading'
  const v = previewReport(r, { ...summaryOnly, result: true, messages: true })
  assert.equal(v.hidden, 1)
  assert.doesNotMatch(v.text, /example|\u202e/)
  assert.match(v.text, /│ not a heading/)
})
test('export is exactly the preview, exclusive and independent of user project writes', (t) => {
  const root = home(t),
    r = sample()
  const v = previewReport(r, summaryOnly)
  assert.throws(() => saveReport(root, r, { ...summaryOnly, result: true }, v.digest), /重新预览/)
  assert.ok(!existsSync(join(root, 'reports')))
  const name = saveReport(root, r, summaryOnly, v.digest)
  const dir = reportDirectory(root)
  assert.equal(dir, join(root, 'reports'))
  assert.match(name, /^OmniTeam-[\d-]+[a-f0-9]{8}\.txt$/)
  assert.notEqual(name, saveReport(root, r, summaryOnly, v.digest))
  assert.equal(readFileSync(join(dir, name), 'utf8'), v.text)
  assert.equal(readdirSync(dir).length, 2)
  assert.throws(() => saveReport(root, { ...r, stage: 'rejected' }, summaryOnly, v.digest))
})
test('report destination rejects a link to another directory', (t) => {
  const root = home(t),
    outside = home(t),
    r = sample()
  symlinkSync(outside, join(root, 'reports'), 'junction')
  assert.throws(() => saveReport(root, r, summaryOnly, previewReport(r, summaryOnly).digest), /链接/)
  assert.throws(() => saveAnswer(root, { ...r, stage: 'done' }), /链接/)
  assert.deepEqual(readdirSync(outside), [])
})

test('one-click answer export preserves only the completed text and rejects sensitive or partial content', (t) => {
  const root = home(t)
  const r = sample()
  r.stage = 'done'
  r.result = '# 核对结果\r\n\r\n**完成**\n'
  for (const stage of ['working', 'approval', 'rejected', 'failed', 'shelved', 'interrupted'] as const)
    assert.throws(() => saveAnswer(root, { ...r, stage }), /已完成/)
  for (const result of [
    ' ',
    'hello\u202e',
    'Bearer ' + 'example'.repeat(5),
    'password=' + 'A'.repeat(20),
  ])
    assert.throws(() => saveAnswer(root, { ...r, result }))
  assert.equal(existsSync(join(root, 'reports')), false)
  const name = saveAnswer(root, r)
  assert.match(name, /^OmniTeam-Result-[\d-]+[a-f0-9]{8}\.txt$/)
  assert.equal(readFileSync(join(reportDirectory(root), name), 'utf8'), r.result)
  assert.notEqual(name, saveAnswer(root, r))
})

test('resumed independent review reports link opted-in messages without naming an operator in the summary', () => {
  const r = sample()
  r.restarts = 1
  r.reviewerFamily = 'private-operator'
  r.events[0].route!.activity = 'answer'
  r.events[1].exchange = 'answer'
  r.events[1].sourceCall = 1
  const summary = previewReport(r, summaryOnly)
  assert.match(summary.text, /跨服务商独立审核/)
  assert.match(summary.text, /经确认续跑　1 次/)
  assert.match(summary.text, /答复问题/)
  assert.doesNotMatch(summary.text, /private-|调用 #1/)
  const detail = previewReport(r, { ...summaryOnly, messages: true })
  assert.match(detail.text, /答复　调用 #1/)
  assert.doesNotMatch(detail.text, /private-operator/)
})
