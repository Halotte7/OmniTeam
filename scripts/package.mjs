import { readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, resolve, dirname } from 'node:path'
import { createHash } from 'node:crypto'
if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('Use x64 Windows')
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const sha = (data) => createHash('sha256').update(data).digest('hex')
const release = resolve('release'),
  debug = process.argv.includes('--debug'),
  out = join(release, debug ? 'debug' : 'win-x64')
if (dirname(out) !== release) throw Error('Invalid build directory')
if (existsSync(out)) rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, 'ui'), { recursive: true })
mkdirSync(join(out, 'runtime'))
mkdirSync('.cache', { recursive: true })
const runtime = 'node-v24.24.0-win-x64'
const nodeZip = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
const webZip = 'ce932a5fc2e49a050839434eec3d31f8ff0b7cb8e2ffcc79cb541b256f4b1f2b'
const wv = '1.0.4402.50'
function extract(name, url, hash, entries) {
  const archive = resolve('.cache', name + '.zip')
  if (!existsSync(archive))
    execFileSync(
      'curl.exe',
      ['-fsSL', '--retry', '3', '--proto', '=https', '--proto-redir', '=https', url, '-o', archive],
      { windowsHide: true },
    )
  if (sha(readFileSync(archive)) !== hash) throw Error('Unexpected checksum for ' + name)
  const ps =
    'Add-Type -AssemblyName System.IO.Compression.FileSystem; $ErrorActionPreference="Stop"; $zip=[IO.Compression.ZipFile]::OpenRead($env:ARCHIVE); try {' +
    Object.entries(entries)
      .map(
        ([file, to]) =>
          '[IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry("' +
          file +
          '"), [IO.Path]::Combine($env:OUTPUT,"' +
          to +
          '"), $true);',
      )
      .join('') +
    '} finally {$zip.Dispose()}'
  execFileSync(
    join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-NonInteractive', '-Command', ps],
    { env: { ...process.env, ARCHIVE: archive, OUTPUT: out }, windowsHide: true },
  )
}
extract('node', 'https://nodejs.org/dist/v24.24.0/' + runtime + '.zip', nodeZip, {
  [runtime + '/node.exe']: 'runtime/node.exe',
  [runtime + '/LICENSE']: 'runtime/LICENSE-Node.txt',
})
extract(
  'wv',
  'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/' +
    wv +
    '/microsoft.web.webview2.' +
    wv +
    '.nupkg',
  webZip,
  {
    'lib/net462/Microsoft.Web.WebView2.Core.dll': 'Microsoft.Web.WebView2.Core.dll',
    'lib/net462/Microsoft.Web.WebView2.WinForms.dll': 'Microsoft.Web.WebView2.WinForms.dll',
    'build/native/x64/WebView2Loader.dll': 'WebView2Loader.dll',
    'LICENSE.txt': 'LICENSE-WebView2.txt',
    'NOTICE.txt': 'NOTICE-WebView2.txt',
  },
)
for (const f of ['app.js', 'native.js', 'app.css', 'icon.png', 'manrope.woff2', 'plex.woff2'])
  copyFileSync(join('dist', f), join(out, 'ui', f))
const html = readFileSync('dist/index.html', 'utf8').replace(
  '<script defer',
  '<script defer src="./native.js"></script>\n<script defer',
)
writeFileSync(join(out, 'ui', 'index.html'), html)
copyFileSync('dist/worker.cjs', join(out, 'worker.cjs'))
copyFileSync('scripts/OmniTeam-Node.cmd', join(out, 'OmniTeam-Node.cmd'))
copyFileSync('LICENSE', join(out, 'LICENSE-OmniTeam.txt'))
const notices = [
  'react',
  'react-dom',
  'scheduler',
  'diff',
  'lucide-react',
  'undici',
  'zod',
  '@fontsource-variable/manrope',
  '@fontsource/ibm-plex-mono',
].map((name) => name + '\n\n' + readFileSync(join('node_modules', name, 'LICENSE'), 'utf8'))
notices.push(
  'models.dev · https://github.com/anomalyco/models.dev\n\n' +
    readFileSync('docs/LICENSE-models.dev.txt', 'utf8'),
)
writeFileSync(join(out, 'THIRD-PARTY-NOTICES.txt'), notices.join('\n\n=========================\n\n'))
if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) throw Error('Expected a numeric desktop version')
writeFileSync(
  'dist/Version.cs',
  '[assembly: System.Reflection.AssemblyVersion("' + pkg.version + '.0")]\n',
)
const csc = join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
execFileSync(
  csc,
  [
    '/nologo',
    '/codepage:65001',
    '/target:winexe',
    '/platform:x64',
    '/optimize+',
    '/out:OmniTeam.exe',
    '/win32icon:' + resolve('dist/icon.ico'),
    '/win32manifest:' + resolve('src/windows/OmniTeam.manifest'),
    ...(debug ? ['/define:DEBUG'] : []),
    ...[
      'System.Windows.Forms',
      'System.Drawing',
      'System.Web.Extensions',
      'System.Security',
      'Microsoft.Web.WebView2.Core',
      'Microsoft.Web.WebView2.WinForms',
    ].map((x) => '/r:' + x + '.dll'),
    resolve('src/windows/Desktop.cs'),
    resolve('dist/Version.cs'),
  ],
  { stdio: 'inherit', cwd: out, windowsHide: true },
)
console.log('Built', out)
if (!debug) {
  execFileSync(join(out, 'OmniTeam.exe'), ['--health-check'], {
    cwd: out,
    windowsHide: true,
    timeout: 48000,
  })
  console.log('OK · main view, floating monitor and second launch restore')
}
if (!debug && !process.argv.includes('--dir')) {
  const compiler = resolve('node_modules/innosetup/bin/ISCC.exe')
  execFileSync(compiler, ['/Q', '/DProductVersion=' + pkg.version, resolve('scripts/installer.iss')], {
    windowsHide: true,
    stdio: 'inherit',
  })
  const file = 'OmniTeam-' + pkg.version + '-Setup-x64.exe'
  const portable = 'OmniTeam-' + pkg.version + '-Windows-x64.zip'
  execFileSync(
    join(process.env.SystemRoot, 'System32', 'tar.exe'),
    ['-a', '-cf', join(release, portable), '-C', out, '.'],
    { windowsHide: true },
  )
  const sums =
    [file, portable].map((f) => sha(readFileSync(join(release, f))) + '  ' + f).join('\n') + '\n'
  writeFileSync(join(release, 'SHA256SUMS.txt'), sums)
  console.log(sums)
}
