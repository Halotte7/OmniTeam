// Reproduce the 0.5 demonstration from the three reviewed Windows acceptance runs.
// The captions describe this particular sequence. Refuse other conversation graphs.
// Pass --preview before the date changes. Inspect frames and receipts before publishing.
import { readFileSync, writeFileSync, copyFileSync, mkdirSync, mkdtempSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { evidence } from './evidence.mjs'
import { Resvg } from '@resvg/resvg-js'
import assert from 'node:assert/strict'

const [mixed, night, routed, ...flags] = process.argv.slice(2)
assert.ok(
  mixed && night && routed,
  'node scripts/tour.mjs <autonomy-dir> <overnight-dir> <retry-dir> [--preview]',
)
const preview = flags.includes('--preview')
const capture =
  flags.find((s) => s.startsWith('--capture-dist='))?.slice('--capture-dist='.length) || 'dist'
const ffmpeg = process.env.FFMPEG || 'ffmpeg'
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const sha = (b) => createHash('sha256').update(b).digest('hex')
const proof = evidence(mixed)
const { calls, messages } = proof
assert.equal(proof.scenario, 'cross-checks')
assert.deepEqual(
  [proof.asked, proof.answered, proof.completedLocal, proof.completedSubscription],
  [2, 2, 1, 8],
)
assert.equal(proof.workerSHA256, sha(readFileSync(join(capture, 'worker.cjs'))))
assert.equal(proof.uiSHA256, sha(readFileSync(join(capture, 'app.js'))))
assert.match(proof.output.content, /1\.88 kWh[\s\S]+2\.25 元/)
assert.ok(calls.every((c, i) => c.ok && c.billing === (i === 1 ? 'local' : 'subscription')))
assert.equal(calls[1].model, 'Ollama / qwen2.5:1.5b')
assert.deepEqual(
  messages.filter((m) => m.round).map((m) => [m.sourceCall, m.from, m.exchange, m.to, m.round]),
  [
    [4, 'leader', 'question', 'researcher', 1],
    [5, 'researcher', 'answer', 'leader', 1],
    [6, 'leader', 'question', 'analyst', 2],
    [7, 'analyst', 'answer', 'leader', 2],
  ],
)
assert.equal(messages.length, 10)
assert.deepEqual(
  calls.map((c) => c.activity),
  ['plan', 'work', 'review', 'revise', 'answer', 'revise', 'answer', 'revise', 'review'],
)
const retry = evidence(routed)
const routeDist =
  flags.find((s) => s.startsWith('--route-dist='))?.slice('--route-dist='.length) || 'dist'
assert.equal(retry.workerSHA256, sha(readFileSync(join(routeDist, 'worker.cjs'))))
assert.equal(retry.uiSHA256, sha(readFileSync(join(routeDist, 'app.js'))))
assert.equal(retry.goal, proof.goal)
assert.equal(retry.calls.length, 10)
assert.equal(retry.completedSubscription, 9)
assert.equal(retry.completedLocal, 0)
assert.deepEqual(
  retry.calls.filter((c) => !c.ok).map((c) => [c.sequence, c.billing, c.role]),
  [[3, 'local', 'analyst']],
)
const rejected = read(join(routed, 'trace.json')).events.find(
  (e) => e.from === 'system' && e.to === 'analyst' && e.kind === 'issue',
)
assert.match(rejected.text, /答复重复了原题或缺少内容/)
assert.deepEqual(
  retry.messages.filter((m) => m.round).map((m) => [m.sourceCall, m.from, m.to, m.replyTo]),
  [
    [2, 'researcher', 'analyst', undefined],
    [4, 'analyst', 'researcher', 2],
    [7, 'leader', 'analyst', undefined],
    [8, 'analyst', 'leader', 7],
  ],
)
assert.match(retry.messages.find((m) => m.sourceCall === 6).text, /两位小数/)
assert.match(retry.output.content, /1\.88 kWh[\s\S]+2\.25元/)
assert.doesNotMatch(retry.output.content, /1\.875/)
const overnight = preview ? null : read(join(night, 'overnight-receipts.json'))
if (overnight) {
  assert.equal(overnight.startedWorkerSHA256, proof.workerSHA256)
  assert.equal(overnight.startedUiSHA256, proof.uiSHA256)
  assert.equal(overnight.workerSHA256, sha(readFileSync('dist/worker.cjs')))
  assert.equal(overnight.uiSHA256, sha(readFileSync('dist/app.js')))
  assert.ok(overnight.noReplay && overnight.inputsUnchanged && overnight.localCalendarDays === 1)
  assert.deepEqual(
    [overnight.initialCalls, overnight.reused, overnight.newCalls, overnight.value],
    [2, 2, 1, 42],
  )
  assert.deepEqual(
    overnight.calls.map((c) => c.activity),
    ['plan', 'work', 'review'],
  )
}

mkdirSync('.cache', { recursive: true })
const tmp = mkdtempSync(resolve('.cache/tour-'))
console.log('Review frames and receipts in', tmp)
const scenes = []
const scene = (image, widget, title, en, a, b, caption, seconds, dir = mixed) => {
  scenes.push({ image, widget, title, en, a, b, caption, seconds, dir })
}
const team = (tag, ...args) => scene('team-' + tag, 'widget-' + tag, ...args)
scene(
  'recall',
  ['PV', '光伏', '3 条共享记忆'],
  '按目标匹配项目记忆',
  'Project memory',
  '术语表把 PV 关联到光伏电价。',
  '仅供内查的记录保持未选。',
  'The project glossary links PV to the solar tariff.\nA manual-only note stays unselected.',
  5,
)
scene(
  'scope',
  ['12', '次调用上限', '最多 3 轮协商'],
  '确认模型和共享范围',
  'Permissions',
  '允许 ChatGPT 和本地 Qwen 协作。',
  '保留自动组队，付费 API 关闭。',
  'The user approves Codex and local Qwen, with a limit of 12 calls.\nThe team and discussion partners are chosen automatically.',
  4,
)
team(
  '2-2',
  '负责人派发公示起草任务',
  'Assignment',
  '本地 Qwen 接手分析员的工作。',
  '挂件里可以看到模型和接收人。',
  'The team leader assigns the draft to the analyst.\nOllama runs Qwen locally.',
  4,
)
team(
  '3-3',
  '分析员把草稿交给审核员',
  'First review',
  '审核员检查计算和交付要求。',
  '模型可以随任务阶段切换。',
  'The analyst hands the draft to an independent reviewer.\nCodex checks both the math and the instructions.',
  3,
)
team(
  '4-4',
  '审核员退回草稿',
  'Revision requested',
  '金额正确，但草稿有多余文字，',
  '也缺少逐项核实的记录。',
  'The numbers are correct, but the reviewer flags extra text\nand missing evidence of the two cross-checks.',
  4,
)
team(
  '5-5',
  '第一轮，找研究员核对单位',
  'First question',
  '负责人选了研究员，询问旧汇总',
  '和电表读数为什么相差千倍。',
  'The leader chooses a researcher to resolve a discrepancy\nbetween the meter reading and an old report.',
  4,
)
team(
  '6-6',
  '研究员回传换算依据',
  'First answer',
  '原始读数 1875 Wh 等于',
  '1.875 kWh，旧汇总标错单位。',
  'The researcher confirms that 1875 Wh equals 1.875 kWh.\nThe old report has the wrong unit.',
  3,
)
team(
  '7-7',
  '第二轮，带着答复找分析员',
  'Follow-up',
  '负责人引用已核实的原始电量，',
  '再询问应该在哪一步舍入。',
  'The leader passes the verified value to the analyst\nand asks when to round the number.',
  5,
)
team(
  '8-8',
  '分析员给出计费顺序',
  'Second answer',
  '计费用原始电量，金额 2.25 元。',
  '公示电量才舍入到 1.88 kWh。',
  'The analyst uses the unrounded value to get CNY 2.25.\nOnly the display value is rounded to 1.88 kWh.',
  4,
)
team(
  '9-9',
  '负责人修订后再次送审',
  'Second review',
  '修订稿合并了两次核实结果。',
  '审核员再独立检查一遍。',
  'The leader combines both replies in a revised proposal\nand returns it for independent review.',
  3,
)
scene(
  'approval',
  'trace',
  '沿交接记录回看关键决定',
  'Handoffs',
  '审核通过，等待文件审批。',
  '还可以在挂件里回看两轮问答。',
  'Review is complete. The handoff view links each question\nand reply to the decision. The file still needs approval.',
  4,
)
scene(
  'delivery',
  ['9', '次调用', '8 次订阅 + 1 次本地'],
  '批准后写入公示',
  'Delivery',
  '批准后才写入 meter.txt。',
  '文件内容与提案逐字一致。',
  'After explicit approval, meter.txt is written.\nThe file matches the reviewed proposal byte for byte.',
  4,
)
const route = (tag, ...args) => scene('team-' + tag, 'widget-' + tag, ...args, routed)
route(
  '3-3',
  '相同目标，研究员先问计费',
  'A different route',
  '这一次，研究员负责起草。',
  '这次先向本地分析员核实计费。',
  'The new run takes a different path. The researcher asks\nthe local analyst to check billing before finishing the draft.',
  5,
)
route(
  '4-3',
  '问题不变，切换答复模型',
  'Model switch',
  '本地回复未通过内容核验。',
  '同一分析员换用 Codex 重试。',
  'The local reply fails validation. Its usage remains on record.\nThe analyst retries via an authorised Codex connection.',
  5,
)
route(
  '8-7',
  '审核退回，负责人补核单位',
  'Units checked later',
  '审核员发现依据里小数位数不符。',
  '负责人此时才补问单位换算。',
  'The reviewer flags inconsistent precision. The leader now checks\nthe unit conversion, later than the requested order.',
  5,
)
scene(
  'delivery',
  ['10', '次调用尝试', '9 次订阅 + 1 次本地失败'],
  '再次审批，读回文件',
  'Final check',
  '文件写入后核对了实际内容。',
  '失败回复没有计入有效问答。',
  'The approved text is read back and verified. Only valid\nreplies appear as answers in the handoff history.',
  4,
  routed,
)
const later = (...args) => scene(...args, night)
later(
  'shelved',
  ['2', '份回复已保存', '下一步  ·  独立审核'],
  '另一个项目，先暂存再退出',
  'Save for tomorrow',
  '统计阅览区开放席位时点暂存。',
  '等在途回复保存后再关闭应用。',
  'In a second project, the user shelves a seat count.\nThe current request finishes before the app closes.',
  4,
)
if (overnight) {
  later(
    'inbox',
    ['0', '次自动调用', '跨项目待办任务'],
    '次日从待办任务找回进度',
    'Next day',
    '应用从另一个项目启动。',
    '待办任务保留了昨天的断点。',
    'On the next calendar day the app opens to a different project.\nThe inbox shows yesterday’s checkpoint without sending any request.',
    4,
  )
  later(
    'resume',
    ['10', '次调用剩余', '已保存草稿 1 份'],
    '核对原来的共享内容',
    'Reconfirm access',
    '保留原先的 28 席和 14 席。',
    '暂存后新增的计划没有混入。',
    'The original 28 and 14 seats are still in scope.\nA note added later about future seats is excluded.',
    5,
  )
  later(
    'approval',
    ['1', '次新增调用', '仅执行独立审核'],
    '确认后只运行未完成的审核',
    'Resume',
    '复用昨天的计划和草稿。',
    '离线等待时间不算工作时长。',
    'After confirmation only the reviewer runs.\nTwo earlier replies are reused and downtime is excluded.',
    4,
  )
  later(
    'delivery',
    ['42', '席开放', '28 + 14'],
    '核对席位，再批准交付',
    'Final check',
    '单独批准后写入 seats.txt。',
    '读回文件，核对结果为 42。',
    'The reviewed total is 42 seats. After separate approval,\nthe file is written and read back for verification.',
    4,
  )
}

const ink = '#19253f',
  muted = '#566984',
  purple = '#464bdd'
const rect = (x, y, w, h, color, r = 0) =>
  '<rect x="' +
  x +
  '" y="' +
  y +
  '" width="' +
  w +
  '" height="' +
  h +
  '" rx="' +
  r +
  '" fill="' +
  color +
  '"/>'
const label = (x, y, size, value, colour = ink, bold = false, anchor = 'start') =>
  '<text x="' +
  x +
  '" y="' +
  y +
  '" font-family="Microsoft YaHei, Microsoft YaHei UI, Arial" font-size="' +
  size +
  '" font-weight="' +
  (bold ? 700 : 400) +
  '" fill="' +
  colour +
  '" text-anchor="' +
  anchor +
  '">' +
  String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;') +
  '</text>'
const picture = (file, x, y, width, height, icon = false) => {
  const b = readFileSync(file)
  if (!icon) assert.deepEqual([b.readUInt32BE(16), b.readUInt32BE(20)], [width, height], file)
  return (
    '<image x="' +
    x +
    '" y="' +
    y +
    '" width="' +
    width +
    '" height="' +
    height +
    '" href="data:image/png;base64,' +
    b.toString('base64') +
    '"/>'
  )
}
const still = (s, i) => {
  const { image, widget, title, en, a, b, dir } = s
  const card = Array.isArray(widget)
  const n = String(i + 1).padStart(2, '0')
  const progress = scenes
    .map((_, k) =>
      rect(
        48 + (1824 * k) / scenes.length,
        1046,
        1824 / scenes.length - 4,
        4,
        k <= i ? purple : '#d5dcef',
        2,
      ),
    )
    .join('')
  const cx = 1630
  const mat =
    '<svg width="1920" height="1080" xmlns="http://www.w3.org/2000/svg">' +
    rect(0, 0, 1920, 1080, '#eff3fa') +
    picture('dist/icon.png', 48, 37, 62, 62, true) +
    label(128, 82, 40, 'OmniTeam', ink, true) +
    label(376, 81, 24, '0.5.0', muted) +
    rect(485, 50, 2, 38, '#cbd3e4') +
    label(530, 82, 37, title, ink, true) +
    label(1368, 78, 24, en, purple, true, 'end') +
    label(1870, 78, 22, n + '  /  ' + scenes.length, muted, false, 'end') +
    rect(43, 136, 1330, 870, '#dfe6f3', 6) +
    picture(join(dir, image + '.png'), 48, 141, 1320, 860) +
    label(
      cx,
      192,
      23,
      card ? (dir === night ? '跨日恢复' : '本轮协作') : '桌面悬浮挂件',
      purple,
      true,
      'middle',
    ) +
    (card
      ? label(cx, 445, 114, widget[0], ink, true, 'middle') +
        label(cx, 525, 39, widget[1], purple, true, 'middle') +
        rect(cx - 115, 578, 230, 2, '#c6cee5') +
        label(cx, 643, 28, widget[2], muted, false, 'middle')
      : picture(join(dir, widget + '.png'), cx - 178, 234, 356, 470)) +
    label(cx, 786, 26, a, ink, true, 'middle') +
    label(cx, 831, 26, b, ink, true, 'middle') +
    rect(cx - 175, 886, 350, 2, '#d6dded') +
    label(
      cx,
      943,
      22,
      dir === night ? 'Codex CLI  /  ChatGPT' : 'Codex CLI  +  Ollama',
      muted,
      true,
      'middle',
    ) +
    label(
      cx,
      990,
      20,
      dir === night
        ? 'Windows 跨日实测  ·  等待已压缩'
        : dir === routed
          ? '0.5 检索提速前  ·  等待已压缩'
          : '0.5 候选版实测  ·  等待已压缩',
      muted,
      false,
      'middle',
    ) +
    progress +
    '</svg>'
  const png = new Resvg(mat, {
    font: {
      loadSystemFonts: !process.env.WINDIR,
      defaultFontFamily: 'Microsoft YaHei',
      fontFiles: process.env.WINDIR
        ? ['msyh.ttc', 'msyhbd.ttc', 'arial.ttf', 'arialbd.ttf'].map((f) =>
            join(process.env.WINDIR, 'Fonts', f),
          )
        : [],
    },
  })
    .render()
    .asPng()
  writeFileSync(join(tmp, n + '.png'), png)
  if (dir === mixed && image === 'team-7-7') {
    const pair =
      '<svg width="1776" height="908" xmlns="http://www.w3.org/2000/svg">' +
      rect(0, 0, 1776, 908, '#eef2fa') +
      picture(join(dir, image + '.png'), 24, 24, 1320, 860) +
      picture(join(dir, widget + '.png'), 1382, 219, 356, 470) +
      '</svg>'
    writeFileSync(
      join(tmp, 'coordination.png'),
      new Resvg(pair, { font: { loadSystemFonts: false } }).render().asPng(),
    )
  }
  return n + '.png'
}
let total = 0
const playlist = [],
  subtitles = []
const stamp = (t) => new Date(t * 1000).toISOString().slice(11, 23).replace('.', ',')
scenes.forEach((s, i) => {
  const frame = still(s, i)
  playlist.push("file '" + frame + "'", 'duration ' + s.seconds)
  if (i === scenes.length - 1) playlist.push("file '" + frame + "'")
  subtitles.push(i + 1, stamp(total) + ' --> ' + stamp(total + s.seconds - 0.04), s.caption, '')
  total += s.seconds
})
writeFileSync(join(tmp, 'list.txt'), playlist.join('\n') + '\n')
writeFileSync(join(tmp, 'en.srt'), subtitles.join('\n') + '\n')
writeFileSync(join(tmp, 'autonomy-receipts.json'), JSON.stringify(proof, null, 2) + '\n')
for (const [name, from] of [
  ['relay', 'widget-5-5'],
  ['handoffs', 'trace'],
  ['recall', 'recall'],
])
  copyFileSync(join(mixed, from + '.png'), join(tmp, name + '.png'))
if (overnight)
  for (const f of ['resume.png', 'overnight-receipts.json']) copyFileSync(join(night, f), join(tmp, f))
const movie = 'OmniTeam-demo.mp4'
const run = (...args) =>
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], {
    windowsHide: true,
    cwd: tmp,
  })
// Compress the time between real monitor updates. No synthetic messages or interpolation.
const gif = 'handoff.gif'
const panels = scenes.filter((s) => s.dir === mixed && typeof s.widget === 'string').map((s) => s.widget)
assert.equal(panels.length, 9)
panels.forEach((name, index) =>
  copyFileSync(join(mixed, name + '.png'), join(tmp, 'panel' + index + '.png')),
)
run(
  '-framerate',
  '1/2',
  '-i',
  'panel%d.png',
  '-filter_complex_threads',
  '2',
  '-filter_complex',
  '[0:v]split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=bayer:bayer_scale=5',
  '-loop',
  '0',
  '-final_delay',
  '300',
  gif,
)
run('-xerror', '-i', gif, '-frames:v', String(panels.length), '-f', 'null', '-')
run(
  '-f',
  'concat',
  '-safe',
  '0',
  '-i',
  'list.txt',
  '-i',
  'en.srt',
  '-t',
  String(total),
  '-map',
  '0:v',
  '-map',
  '1:0',
  '-an',
  '-vf',
  'fps=24,format=yuv420p',
  '-c:v',
  'libx264',
  '-g',
  '48',
  '-crf',
  '15',
  '-preset',
  'fast',
  '-threads',
  '3',
  '-c:s',
  'mov_text',
  '-metadata:s:s:0',
  'language=eng',
  '-disposition:s:0',
  '0',
  '-metadata',
  'title=OmniTeam 0.5 · Windows walkthrough',
  '-movflags',
  '+faststart',
  movie,
)
run('-xerror', '-threads', '3', '-i', movie, '-map', '0:v:0', '-f', 'null', '-')
if (!preview) {
  for (const name of [
    'coordination.png',
    'recall.png',
    'relay.png',
    'handoffs.png',
    'resume.png',
    'autonomy-receipts.json',
    'overnight-receipts.json',
    gif,
    movie,
  ])
    copyFileSync(join(tmp, name), join('docs/media', name))
  mkdirSync('release', { recursive: true })
  copyFileSync(join(tmp, movie), join('release', movie))
}
console.log({ preview, scenes: scenes.length, total, sha256: sha(readFileSync(join(tmp, movie))) })
