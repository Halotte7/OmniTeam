// Build a short bilingual walkthrough from one verified --capture session.
// Only screenshots and the anonymous receipt produced by quick-start.mjs are read.
import { Resvg } from '@resvg/resvg-js'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, copyFileSync, existsSync } from 'node:fs'
import { resolve, join, dirname, basename } from 'node:path'
import assert from 'node:assert/strict'

if (!process.argv[2]) throw Error('Pass a reviewed .cache/quick-tour-* directory')
const dir = resolve(process.argv[2])
assert.equal(dirname(dir), resolve('.cache'))
assert.match(basename(dir), /^quick-tour-\w[\w-]*$/)
const read = (f) => readFileSync(join(dir, f))
const record = JSON.parse(read('receipt.json'))
assert.equal(record.verified, true)
assert.equal(record.version, JSON.parse(readFileSync('package.json', 'utf8')).version)
assert.equal(record.expected, 56)
assert.equal(record.apiCalls + record.changes, 0)
assert.ok(record.calls.length === 3 && record.calls.every((c) => c.billing === 'subscription' && c.ok))
assert.deepEqual(
  record.calls.map((c) => c.from),
  ['leader', 'analyst', 'reviewer'],
)
const frames = [
  ['home', 2.2, '打开工作台，识别本机 ChatGPT 登录', 'OmniTeam detects the existing Codex sign-in.'],
  ['choose', 2.1, '添加模型，选择连接方式', 'Choose API, subscription, or Ollama.'],
  ['search', 2.5, '直接搜 DeepSeek，查看可选型号', 'Search across providers before entering a key.'],
  [
    'price',
    3.2,
    '选中型号，自动带出服务商与单价',
    'Both rates fill in from the catalog. No key is sent.',
  ],
  ...Array.from({ length: 5 }, (_, i) => [
    'decimal-' + i,
    i === 4 ? 2.2 : 0.24,
    '有专属报价时，直接输入小数',
    'Optional custom input rate of $0.035 per million tokens.',
  ]),
  [
    'subscription',
    2.8,
    '订阅使用官方登录，无需填写单价',
    'Subscription profiles use CLI sign-in and have no API price fields.',
  ],
  ['goal', 2.7, '输入目标，保留自动组队', 'Calculate the number of students in eight groups of seven.'],
  [
    'mode',
    2.6,
    '在任务下方选择只读，保留原文',
    'Adjust file permissions inline without losing the goal.',
  ],
  [
    'ready',
    2.8,
    '单个订阅连接，无共享内容，直接启动',
    'One subscription profile and no shared data. Start with one click.',
  ],
  ['planning', 2.1, '负责人拆解任务', 'The leader plans the task.'],
  ['working', 2.6, '负责人把计算交给 Analyst', 'The leader assigns the calculation to the analyst.'],
  ['reviewing', 2.6, '审核员复核结果', 'A separate reviewer call checks the result.'],
  ['done', 3.6, '交付 56 人，三次订阅调用', '56 students, three subscription calls and no API calls.'],
]
const folder = mkdtempSync(resolve('.cache/quick-video-'))
const fonts = process.env.WINDIR
  ? ['msyh.ttc', 'msyhbd.ttc', 'arial.ttf'].map((n) => join(process.env.WINDIR, 'Fonts', n))
  : []
const output = join(folder, 'quick-start.mp4')
const total = frames.reduce((n, f) => n + Math.round(25 * f[1]), 0)
let tick = 0,
  lines = [],
  subs = []
const stamp = (t) => new Date(t * 40).toISOString().slice(11, 23).replace('.', ',')
for (const [i, [file, seconds, heading, caption]] of frames.entries()) {
  const png = read(file + '.png')
  const len = Math.round(seconds * 25)
  assert.equal(png.readUInt32BE(16), 1280)
  assert.equal(png.readUInt32BE(20), 760)
  const n = String(i + 1).padStart(2, '0')
  const label = file.startsWith('decimal') ? '05' : String(i > 8 ? i - 3 : i + 1).padStart(2, '0')
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="1408" height="896">',
    '<rect width="1408" height="896" fill="#10192d"/>',
    '<rect x="64" y="24" width="49" height="46" rx="12" fill="#5266ed"/>',
    '<g fill="#f5f8ff" font-family="Microsoft YaHei">',
    '<text x="88" y="55" text-anchor="middle" font-size="21" font-weight="bold">' + label + '</text>',
    '<text x="134" y="57" font-size="28" font-weight="bold">' + heading + '</text>',
    '<text x="1344" y="42" text-anchor="end" font-size="17" font-weight="bold">OmniTeam ' +
      record.version +
      '</text>',
    '<text x="1344" y="68" text-anchor="end" fill="#b2c4ed" font-size="15">Windows 实测画面 · 已压缩等待时间</text></g>',
    '<image x="64" y="92" width="1280" height="760" href="data:image/png;base64,' +
      png.toString('base64') +
      '"/>',
    '<rect x="64" y="871" width="1280" height="4" rx="2" fill="#303f5d"/>',
    '<rect x="64" y="871" width="' +
      (1280 * (tick + len)) / total +
      '" height="4" rx="2" fill="#71e5cd"/>',
    '</svg>',
  ].join('')
  const render = new Resvg(svg, {
    font: { fontFiles: fonts, defaultFontFamily: 'Microsoft YaHei', loadSystemFonts: !fonts.length },
  })
  writeFileSync(join(folder, n + '.png'), render.render().asPng())
  lines.push("file '" + n + ".png'", 'duration ' + (len / 25).toFixed(2))
  if (!file.startsWith('decimal-') || file === 'decimal-4') {
    const start = file === 'decimal-4' ? tick - 24 : tick
    subs.push([String(subs.length + 1), stamp(start) + ' --> ' + stamp(tick + len), caption].join('\n'))
  }
  tick += len
}
lines.push("file '" + frames.length + ".png'")
writeFileSync(join(folder, 'cuts.txt'), lines.join('\n') + '\n')
writeFileSync(join(folder, 'en.srt'), subs.join('\n\n') + '\n')
const ffmpeg = process.env.FFMPEG || 'ffmpeg'
function encode(args) {
  execFileSync(ffmpeg, ['-hide_banner', '-nostdin', '-loglevel', 'error', ...args], {
    windowsHide: true,
    cwd: folder,
    timeout: 240000,
  })
}
encode([
  '-f',
  'concat',
  '-i',
  'cuts.txt',
  '-i',
  'en.srt',
  '-map',
  '0:v',
  '-map',
  '1:s',
  '-vf',
  'fps=25',
  '-t',
  (tick / 25).toFixed(2),
  '-c:v',
  'libx264',
  '-threads',
  '4',
  '-crf',
  '15',
  '-preset',
  'fast',
  '-pix_fmt',
  'yuv420p',
  '-c:s',
  'mov_text',
  '-metadata:s:s:0',
  'language=eng',
  '-disposition:s:0',
  '0',
  '-metadata',
  'title=OmniTeam ' + record.version + ' · Windows',
  '-movflags',
  '+faststart',
  output,
])
encode(['-xerror', '-i', output, '-f', 'null', '-'])
if (process.argv.includes('--publish-reviewed')) {
  const dest = resolve('docs/media')
  mkdirSync(dest, { recursive: true })
  const copy = (src, to) => {
    const target = join(dest, to)
    if (existsSync(target) && !process.argv.includes('--replace')) throw Error('File exists: ' + to)
    copyFileSync(src, target)
  }
  copy(output, 'quick-start.mp4')
  for (const [file, target] of [
    ['price', 'model-pricing'],
    ['decimal-4', 'model-decimal'],
    ['ready', 'quick-workspace'],
    ['done', 'quick-result'],
  ])
    copy(join(dir, file + '.png'), target + '.png')
  copy(join(dir, 'receipt.json'), 'quick-receipts.json')
}
console.log(output, tick / 25 + 's', createHash('sha256').update(readFileSync(output)).digest('hex'))
