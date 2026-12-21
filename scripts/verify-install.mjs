import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, realpathSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { copyFileSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { seedUpgrade, inspectUpgrade, carryDialogue } from './upgrade-data.mjs'

if (process.platform !== 'win32') throw Error('Verify on Windows')
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const release = resolve('release')
const system32 = join(process.env.SystemRoot, 'System32')
const registry = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\{B18D236A-35D9-4114-935D-E1DA0F417109}_is1`
const options = { windowsHide: true, timeout: 90000, encoding: 'utf8' }
function installed() {
  const result = spawnSync(join(system32, 'reg.exe'), ['query', registry], options)
  if (result.error) throw result.error
  return result.status === 0 ? result.stdout : null
}
const initialState = installed()
const supported = {
  '0.6.0': '031b7f69b1237c4f065dfe8f8dabf15d8ef1c0288fcf8fd68a0ab45a2abc766a',
  '0.2.0': '427a515018cb348ccdaba995bb0f557c403ebf6ba54e5a6a62dba4b998bdb4e3',
  '0.3.0': '1faabeeffdfe9b2e9d026cb830b0b33fab6191674a3eac14c763627b4b74578e',
  '0.4.0': 'bb788702e490a6e906a9ff7f1ebe7612f4a29b40af88439b78353499e551de94',
  '0.5.0': '1f8e3d9a4d5070c6f54dce0c48d725def07f93058e168655f76ce14962860971',
  '0.3.1': 'e28bb33c1ad278db8b369b8bd29ee6be9d5de7f20d99140042822c13211f0720',
}
const targetVersions = process.argv.filter((flag) => flag.startsWith('--upgrade-'))
if (targetVersions.length > 1) throw Error('Specify one historical version per test')
const from = targetVersions[0]?.slice('--upgrade-'.length)
const upgrade = !!targetVersions.length
if (upgrade && !Object.hasOwn(supported, from)) throw Error('Unsupported upgrade path')
const previous = 'OmniTeam-' + from + '-Setup-x64.exe'
const previousHash = supported[from]
const previousPath = join(release, 'v' + from, previous)
if (upgrade) assert.equal(hash(previousPath), previousHash, 'Unexpected historical installation package')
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
  const base = join(release, 'win-x64')
  const components = readdirSync(base, { recursive: true, withFileTypes: true }).filter((c) =>
    c.isFile(),
  )
  assert.ok(components.length > 0)
  for (const file of components) {
    const component = join(file.parentPath, file.name).slice(base.length + 1)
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
const installArgs = [...silent, '/NOCLOSEAPPLICATIONS', '/NOICONS', '/STANDALONE=1', '/DIR=' + target]
const oldInstaller = join(source, previous)
let home, seed
try {
  if (upgrade) {
    copyFileSync(previousPath, oldInstaller)
    assert.equal(hash(oldInstaller), previousHash)
    run(oldInstaller, [...installArgs, '/LOG=' + resolve('.cache', 'previous-install.log')])
    run(join(target, 'OmniTeam.exe'), ['--health-check'])
    home = mkdtempSync(join(cache, 'OmniTeam-upgrade-data-'))
    seed = await seedUpgrade(target, home, from)
    console.log('OK', from, 'clean install, three calls and a pending proposal with no files written')
  }
  const upgradeNow = () => run(staged, [...installArgs, '/LOG=' + resolve('.cache', 'install.log')])
  if (from === '0.4.0') {
    const extra = join(home, 'legacy-session')
    mkdirSync(extra)
    await carryDialogue(target, extra, upgradeNow)
  } else upgradeNow()
  verify(target)
  if (seed) {
    await inspectUpgrade(target, home, seed)
    console.log(
      'OK upgrade preserved theme, memory, models and proposal, no replay, explicit approval verified on disk',
    )
  }
  console.log('OK standalone install, file comparison, installed app and monitor')
} finally {
  if (
    home &&
    dirname(home) === cache &&
    realpathSync.native(home) === home &&
    home.startsWith(join(cache, 'OmniTeam-upgrade-data-'))
  )
    rmSync(home, { recursive: true, force: true, maxRetries: 5 })
  if (dirname(source) === cache && realpathSync.native(source) === source) {
    if (upgrade && existsSync(oldInstaller)) unlinkSync(oldInstaller)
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
    for (let i = 0; i < 70 && existsSync(target) && readdirSync(target).length; i++) await delay(100)
    if (
      existsSync(target) &&
      dirname(target) === parent &&
      realpathSync.native(target) === target &&
      !readdirSync(target).length
    )
      rmdirSync(target)
    assert.ok(
      !existsSync(exe) && !existsSync(target) && installed() === initialState,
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
