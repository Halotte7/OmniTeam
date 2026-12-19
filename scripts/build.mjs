import { build } from 'esbuild'
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises'
import { Resvg } from '@resvg/resvg-js'
import pngToIco from 'png-to-ico'
await mkdir('dist', { recursive: true })
const mark = await readFile('assets/mark.svg')
const icon = new Resvg(mark, { fitTo: { mode: 'width', value: 512 } }).render().asPng()
await writeFile('dist/icon.png', icon)
await writeFile('dist/icon.ico', await pngToIco('dist/icon.png'))
await copyFile('src/ui/index.html', 'dist/index.html')
await copyFile(
  'node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
  'dist/manrope.woff2',
)
await copyFile(
  'node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2',
  'dist/plex.woff2',
)
await Promise.all([
  build({
    entryPoints: ['src/desktop/main.ts', 'src/desktop/preload.ts', 'src/desktop/worker.ts'],
    outdir: 'dist',
    bundle: true,
    external: ['electron'],
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    outExtension: { '.js': '.cjs' },
    legalComments: 'eof',
  }),
  build({
    entryPoints: ['src/ui/native.ts'],
    outdir: 'dist',
    bundle: true,
    target: 'chrome120',
    minify: true,
  }),
  build({
    entryPoints: ['src/ui/app.tsx'],
    outdir: 'dist',
    bundle: true,
    target: 'chrome140',
    minify: true,
    external: ['*.woff2'],
    define: { 'process.env.NODE_ENV': '"production"' },
    legalComments: 'eof',
  }),
])
