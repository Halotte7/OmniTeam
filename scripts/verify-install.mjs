import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, realpathSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { copyFileSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'

if (process.platform !== 'win32') throw Error('Verify on Windows')
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const release = resolve('release')
const system32 = join(process.env.SystemRoot, 'System32')
const registry = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\{B18D236A-35D9-4114-935D-E1DA0F417109}_is1`
const options = { windowsHide: true, timeout: 90000, encoding: 'utf8' }
function installed() {
  const result = spawnSync(join(system32, 'reg.exe'), ['query', registry], options)
  if (result.error) throw result.error
  return result.status === 0
}
const initialState = installed()
const zip = 'OmniTeam-' + version + '-Windows-x64.zip'
const installer = 'OmniTeam-' + version + '-Setup-x64.exe'
const sums = readFileSync(join(release, 'SHA256SUMS.txt'), 'utf8').split(/\r?\n/)
function hash(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}
for (const file of [zip, installer])
  assert.ok(sums.includes(hash(join(release, file)) + '  ' + file), 'Digest mismatch for ' + file)
console.log('OK SHA-256 manifest')
mkdirSync('.cache', { recursive: true })
const inPrograms = process.argv.includes('--user-location')
const cache = realpathSync.native(inPrograms ? tmpdir() : '.cache')
const run = (file, args) => execFileSync(file, args, options)
function verify(dir) {
  for (const component of [
    'OmniTeam.exe',
    'worker.cjs',
    'OmniTeam-Node.cmd',
    'ui/app.js',
    'runtime/node.exe',
  ]) {
    assert.equal(
      hash(join(dir, component)),
      hash(join(release, 'win-x64', component)),
      component + ' differs from build',
    )
  }
  run(join(dir, 'OmniTeam.exe'), ['--health-check'])
}
const portable = mkdtempSync(join(cache, 'portable-test-'))
try {
  const tar = join(system32, 'tar.exe')
  const archive = join(release, zip)
  for (const item of run(tar, ['-tf', archive]).trim().split(/\r?\n/)) {
    assert.ok(!/^(?:[a-z]:|[\\/])|(?:^|[\\/])\.\.(?:[\\/]|$)/i.test(item), 'Unsafe archive member')
  }
  run(tar, ['-xf', archive, '-C', portable])
  verify(portable)
  console.log('OK unzipped portable app launched both windows and the service')
} finally {
  if (dirname(portable) === cache && realpathSync.native(portable) === portable)
    rmSync(portable, { recursive: true, force: true, maxRetries: 4 })
}
const parent = inPrograms ? realpathSync.native(join(process.env.LOCALAPPDATA, 'Programs')) : cache
const source = mkdtempSync(join(cache, 'OmniTeam-setup-test-'))
const staged = join(source, installer)
copyFileSync(join(release, installer), staged)
assert.equal(hash(staged), hash(join(release, installer)))
const target = mkdtempSync(join(parent, 'OmniTeam-install-test-'))
const silent = ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART']
try {
  run(staged, [
    ...silent,
    '/NOICONS',
    '/STANDALONE=1',
    '/DIR=' + target,
    '/LOG=' + resolve('.cache', 'install.log'),
  ])
  verify(target)
  console.log('OK standalone install, file comparison, installed app and monitor')
} finally {
  if (dirname(source) === cache && realpathSync.native(source) === source) {
    unlinkSync(staged)
    rmdirSync(source)
  }
  const uninstaller = join(target, 'unins000.exe')
  if (
    existsSync(uninstaller) &&
    dirname(realpathSync.native(uninstaller)) === target &&
    dirname(target) === parent
  ) {
    run(uninstaller, silent)
    const exe = join(target, 'OmniTeam.exe')
    for (let i = 0; i < 50 && existsSync(exe); i++) await delay(100)
    assert.ok(
      !existsSync(exe) && installed() === initialState,
      'Incomplete uninstall or unexpected registration change',
    )
    console.log('OK uninstalled test application')
  } else if (
    existsSync(target) &&
    dirname(target) === parent &&
    realpathSync.native(target) === target &&
    !readdirSync(target).length
  ) {
    rmdirSync(target)
  } else throw Error('Missing uninstaller. Review .cache/install.log')
}
