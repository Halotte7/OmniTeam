import { readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { Resvg } from '@resvg/resvg-js'
const dir = resolve(process.argv[2]),
  ffmpeg = process.env.FFMPEG || 'ffmpeg'
const frames = JSON.parse(readFileSync(join(dir, 'frames.json')))
const proof = JSON.parse(readFileSync(join(dir, 'proof.json')))
if (
  !proof.approved ||
  proof.worker !== 'bundled' ||
  !proof.checks?.approvedFilesMatch ||
  !(proof.parallelOverlapMs > 0)
)
  throw Error('A verified native parallel run is required')
const negotiated = proof.handoffs?.some((h) => h.exchange === 'decision')
const sections = [
  ['input', '新建项目', '工作区与悬浮挂件独立显示。', 'Start a project', 2],
  ['memory', '项目记忆', '记录这个项目的规则，启动时可以逐条选择。', 'Project memory', 4],
  [
    'example',
    '提出目标',
    proof.localModel
      ? '选好两位成员与模型，指定 Designer 向 Analyst 提问。'
      : '给出文件名、分工要求和验收条件。',
    'Set the goal',
    5,
  ],
  ['scope', '确认授权', '核对共享范围、订阅通道和调用上限。', 'Check permissions', 3],
  ['plan', '团队规划', '负责人拆分任务，确定分工与依赖关系。', 'Plan the work', 3],
  ['parallel', '并行执行', 'Designer 写欢迎语，Analyst 整理开放时间。', 'Work in parallel', 6],
  [
    'dialogue',
    '成员问答',
    'Designer 通过 Codex 提问，本地 Analyst 用 Ollama 答复。',
    'Consult a teammate',
    4,
  ],
  negotiated
    ? [
        'review',
        '协商与审核',
        '两份草稿有分歧，负责人合并提案，再交由审核员检查。',
        'Resolve and review',
        9,
      ]
    : ['review', '交叉审核', '审核员根据原始要求核对成员报告和文件提案。', 'Review handoffs', 4],
  [
    'renewal',
    '追加授权',
    '达到上限时暂停，检查已完成的工作，明确批准追加次数。',
    'Approve more calls',
    4,
  ],
  ['resumed', '从断点继续', '保留已经验证的交付和用量，只补做剩余步骤。', 'Resume the task', 4],
  ['diff', '审批变更', '检查逐行差异。批准之前，提案留在独立工作区。', 'Approve changes', 5],
  ['delivery', '交付文件', '两份文件已写入项目，内容与审核稿一致。', 'Deliver files', 3],
  ['trace', '追溯消息', '从挂件定位原文，再查看这条答复对应的调用回执。', 'Trace a reply', 5],
  ['usage', '检查用量', '订阅调用和 API 费用分开记录，未返回的额度显示为未知。', 'Inspect usage', 4],
]
const compact = join(dir, 'edit')
mkdirSync(compact, { recursive: true })
let index = 0
function text(x, y, value, size, ink = '#162443', weight = 'normal') {
  return (
    '<text x="' +
    x +
    '" y="' +
    y +
    '" font-size="' +
    size +
    '" fill="' +
    ink +
    '" font-weight="' +
    weight +
    '" font-family="Microsoft YaHei, Microsoft YaHei UI, Arial">' +
    value +
    '</text>'
  )
}
for (const [id, name, desc, en, seconds] of sections) {
  const group = frames.filter((f) => f.chapter === id)
  if (group.length === 0) continue
  const mark = readFileSync('dist/icon.png').toString('base64')
  const svg =
    '<svg width="1920" height="1080" xmlns="http://www.w3.org/2000/svg"><rect width="1920" height="1080" fill="#eef2fa"/>' +
    '<rect width="1920" height="100" fill="#ffffff"/><image x="53" y="24" width="52" height="52" href="data:image/png;base64,' +
    mark +
    '"/>' +
    text(122, 64, 'OmniTeam', 36, '#18243a', 'bold') +
    text(371, 62, name, 30, '#4053cb', 'bold') +
    text(575, 61, desc, 25) +
    '<rect x="48" y="132" width="1376" height="902" rx="10" fill="#dce3f3"/>' +
    text(1482, 207, '桌面悬浮挂件', 26, '#1e3156', 'bold') +
    text(1482, 248, 'Live monitor', 21, '#607298') +
    text(
      1482,
      908,
      proof.localModel ? 'ChatGPT  +  Ollama' : 'Codex CLI  /  ChatGPT',
      23,
      '#273c6a',
      'bold',
    ) +
    text(1482, 948, '原生应用实录 · 等待片段已加速', 19, '#57698a') +
    text(1482, 1006, en, 24, '#4053cb', 'bold') +
    '</svg>'
  const base = new Resvg(svg, { font: { loadSystemFonts: true, defaultFontFamily: 'Microsoft YaHei' } })
    .render()
    .asPng()
  const used = seconds * 3
  for (let i = 0; i < used; i++) {
    const source = group[Math.round(((group.length - 1) * i) / (used - 1))].id
    const n = String(index++).padStart(4, '0')
    writeFileSync(join(compact, 'mat' + n + '.png'), base)
    for (const key of ['main', 'panel'])
      copyFileSync(join(dir, key + source + '.png'), join(compact, key + n + '.png'))
  }
}
const out = resolve('docs/media/OmniTeam-demo.mp4')
execFileSync(
  ffmpeg,
  [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    ...['mat', 'main', 'panel'].flatMap((p) => ['-framerate', '3', '-i', p + '%04d.png']),
    '-filter_complex_threads',
    '2',
    '-filter_complex',
    '[1:v]scale=1364:890:force_original_aspect_ratio=decrease:flags=lanczos[main];[2:v]scale=412:-2:flags=lanczos[panel];[0:v][main]overlay=54:138[base];[base][panel]overlay=1462:278,fps=24,format=yuv420p[done]',
    '-map',
    '[done]',
    '-frames:v',
    String(index * 8),
    '-an',
    '-vcodec',
    'libx264',
    '-threads',
    '3',
    '-crf',
    '15',
    '-preset',
    'fast',
    '-movflags',
    '+faststart',
    out,
  ],
  { cwd: compact, windowsHide: true, stdio: 'inherit' },
)
console.log(out, index / 3, 's')
