import { randomUUID } from 'node:crypto'
import { mkdtempSync, realpathSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Engine, approve } from '../src/core/engine'
import { defaultProfile, defaults } from '../src/shared'
import { providers } from '../src/providers'
import { totals } from '../src/core/router'
import assert from 'node:assert/strict'
async function run() {
  if (!process.argv.includes('--confirm-subscription'))
    throw Error('Explicit subscription consent required')
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'omni-validation-')))
  const project = { id: 'test', name: '回归测试', root, memory: '' }
  let n = 0
  const engine = new Engine({
    project,
    base: join(root, '.history'),
    roles: defaults,
    profiles: [defaultProfile(randomUUID())],
    spec: {
      goal: '请为一座社区图书馆做两个独立的简短中文文案文件。由 Designer 在 welcome.md 写一句欢迎语，Analyst 在 hours.txt 写开放时间（周二至周日 9:00 至 17:00，周一闭馆）。请分成两个并行任务，互不依赖，不要添加其他文件。',
      parallel: 2,
      budget: 0,
      calls: 7,
      selected: [],
      folder: '',
      mode: 'guided',
      allowFiles: true,
      useMemory: false,
    },
    stats: {},
    invoke: providers(async () => undefined),
    save: (r) => {
      for (const e of r.events.slice(n))
        console.log(new Date(e.at).toISOString(), e.kind, e.from, e.to, e.text.slice(0, 200))
      n = r.events.length
    },
  })
  const result = await engine.start()
  console.log('Complete', result.stage, result.commit, totals(result))
  assert.equal(result.stage, 'approval')
  assert.equal(result.jobs.length, 2)
  assert.equal(result.changes.length, 2)
  assert.ok(!existsSync(join(root, 'hours.txt')))
  approve(result, project, true)
  assert.match(readFileSync(join(root, 'hours.txt'), 'utf8'), /周一|星期一|星期壹/)
  assert.ok(readFileSync(join(root, 'welcome.md'), 'utf8').length)
  console.log('LIVE OK')
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
