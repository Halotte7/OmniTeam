import { execFileSync, spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
if (process.platform === 'win32' && process.env.OMNI_ELECTRON !== '1') {
  execFileSync(process.execPath, ['scripts/package.mjs', '--dir'], {
    stdio: 'inherit',
    windowsHide: true,
  })
  const worker = resolve('release/win-x64/worker.cjs')
  process.argv = [process.execPath, worker, '--desktop']
  await import(pathToFileURL(worker).href)
} else {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const app = spawn((await import('electron')).default, ['.'], { stdio: 'inherit', env })
  app.once('exit', (code) => {
    process.exitCode = code ?? 1
  })
}
