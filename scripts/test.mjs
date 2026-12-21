// Give each test or build its own ignored temp directory. On Windows a Node
// installation or the C# compiler may lack access to the system temp folder.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const [target, ...args] = process.argv.slice(2)
const tools = [
  'prepare-smoke',
  'smoke',
  'restart',
  'soak',
  'package',
  'verify-install',
  'experience',
  'workflow',
  'connections',
  'quick-start',
  'monitor',
  'continuity',
]
if (target !== 'unit' && !tools.includes(target)) throw Error('Unknown verification target')
const command =
  target === 'unit'
    ? ['--import', 'tsx', '--test', ...args, 'tests/*.test.ts']
    : ['scripts/' + target + '.mjs', ...args]
const root = realpathSync.native(resolve('.'))
const cache = join(root, '.cache')
mkdirSync(cache, { recursive: true })
if (realpathSync.native(cache) !== cache) throw Error('Unexpected test cache location')
const temp = mkdtempSync(join(cache, 'scratch-' + target + '-'))
try {
  const result = spawnSync(process.execPath, command, {
    windowsHide: true,
    stdio: 'inherit',
    env: { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp },
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
} finally {
  if (dirname(temp) === cache && realpathSync.native(temp) === temp)
    rmSync(temp, { recursive: true, force: true, maxRetries: 4 })
}
