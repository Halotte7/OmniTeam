import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  openSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import {
  callLimit,
  activities,
  exchanges,
  channel,
  defaults,
  live,
  stageNames,
  type ReportPreview,
  type ReportScope,
  type Run,
} from '../shared'
import { checkText, rootPath } from './files'
import { callLog, overlapMs, totals } from './router'

const fmt = (value?: number) => (value == null ? '未知' : String(value))
const dollars = (value?: number) => (value == null ? '未知' : value + ' USD')
const digest = (text: string) => createHash('sha256').update(text).digest('hex')

function checkExport(value: string) {
  checkText(value)
  if (
    /(?:Bearer\s+\S{12,}|github_pat_[\w]{15,}|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}|AIza[\w-]{30,})/i.test(
      value,
    )
  )
    throw Error('可能包含敏感内容，已阻止导出')
}

// Construct a report column by column. Never serialize the stored Run, a raw
// provider error, account metadata, any credential or either body of a change.
export function previewReport(run: Run, scope: ReportScope): ReportPreview {
  if (live(run.stage)) throw Error('请等待本轮结束或进入审批')
  const calls = callLog(run),
    t = totals(run)
  const external = new Map<string, string>()
  function member(id: string): string {
    if (id.includes(',')) return id.split(',').map(member).join('、')
    if (id === 'system') return '调度器'
    if (id === 'user') return '用户'
    if (id === 'team') return '团队'
    const builtin = defaults.find((r) => r.id === id)
    if (builtin) return builtin.name
    if (!external.has(id)) external.set(id, '自定义成员 ' + (external.size + 1))
    return external.get(id)!
  }
  const lines = [
    'OmniTeam · 协作报告',
    '──────────────────',
    '状态　' + stageNames[run.stage],
    '完成分工　' + run.jobs.filter((j) => j.state === 'done').length + ' / ' + run.jobs.length,
    '调用　' +
      run.calls +
      ' / ' +
      callLimit(run) +
      '　·　订阅 ' +
      t.subscription +
      '　·　本地 ' +
      t.local +
      '　·　API ' +
      t.api,
    '已报告 Token　输入 ' +
      fmt(t.hasInput ? t.input : undefined) +
      '　输出 ' +
      fmt(t.hasOutput ? t.output : undefined),
    'API 实际费用　' + (t.api ? dollars(t.actual) : '未调用'),
  ]
  if (run.restarts)
    lines.push(
      '经确认续跑　' +
        run.restarts +
        ' 次' +
        (run.additionalCalls
          ? '，累计批准追加 ' + run.additionalCalls + ' 次，API 预算不变'
          : '，沿用原调用上限'),
    )
  if (run.reviewerFamily) lines.push('审核策略　跨服务商独立审核')
  if (t.unknown) lines.push('缺少完整用量　' + t.unknown + ' 次，已知合计可能不完整')
  if (t.api > t.missing) lines.push('API 估算　' + dollars(t.estimate) + (t.missing ? '（部分）' : ''))
  if (t.pending) lines.push('未收到回执　' + t.pending + ' 次，请核对服务商记录')
  const overlap = overlapMs(calls)
  if (overlap) lines.push('并行时长　' + overlap + ' 毫秒（仅统计有派发和回执时间的调用）')
  if (run.changes.length)
    lines.push(
      '文件提案　' +
        run.changes.length +
        ' 份' +
        (run.delivery
          ? (run.delivery.source === 'approval' ? ' · 批准写入' : ' · 自动写入') + '，写入时已核对'
          : run.stage === 'done'
            ? ' · 未保留写后核对回执'
            : run.stage === 'approval'
              ? ' · 等待批准'
              : run.stage === 'rejected'
                ? ' · 已拒绝'
                : ' · 请核对项目现状'),
    )

  let hidden = 0
  function quoted(value: string) {
    try {
      checkExport(value)
    } catch {
      hidden++
      lines.push('  │ 已隐藏疑似敏感或不安全的内容')
      return
    }
    for (const line of value.split(/\r\n?|\n|\u2028|\u2029/))
      lines.push(
        '  │ ' +
          line.replace(
            /[\x00-\x08\x0B-\x1F\x7F-\x9F\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,
            '�',
          ),
      )
  }
  if (scope.goal) {
    lines.push('', '任务目标')
    quoted(run.spec.goal)
  }
  if (scope.result && run.result) {
    lines.push('', '审核答复')
    quoted(run.result)
  }
  if (scope.paths && run.changes.length) {
    lines.push('', '提案文件名')
    for (const f of run.changes) quoted((f.before === null ? '新增　' : '修改　') + f.path)
  }
  if (calls.length) lines.push('', '调用明细 · 按派发顺序')
  calls.forEach((item, index) => {
    const c = item.charge
    const fields = [
      index + 1 + '. ' + member(item.role),
      channel[item.billing],
      c ? (c.ok ? '完成' : '未成功') : '缺少回执',
    ]
    if (item.route?.activity) fields.push(activities[item.route.activity])
    if (item.route)
      fields.push(
        'L' +
          item.route.level +
          ' → L' +
          item.route.tier +
          (item.route.retry ? '（重试 ' + item.route.retry + '）' : ''),
      )
    if (c) fields.push(c.ms + ' 毫秒', '输入 ' + fmt(c.input), '输出 ' + fmt(c.output))
    if (item.billing === 'api') fields.push('实际 ' + dollars(c?.actualUsd))
    lines.push(fields.join('　'))
    if (scope.models) quoted(item.route?.model || item.model || '未报告模型')
  })
  if (scope.messages) {
    lines.push('', '成员交接')
    for (const e of run.events)
      if (e.kind === 'message') {
        const index =
          e.sourceCall == null ? -1 : calls.findIndex((c) => c.route?.sequence === e.sourceCall)
        const markers = [member(e.from) + ' → ' + member(e.to)]
        if (e.round) markers.push('第' + e.round + '轮')
        if (e.exchange) markers.push(exchanges[e.exchange])
        if (e.replyTo) markers.push('回应 #' + e.replyTo)
        if (index >= 0) markers.push('调用 #' + (index + 1))
        lines.push(markers.join('　'))
        quoted(e.text)
      }
  }
  lines.push('', '文件核对结果仅反映交付当时的状态。订阅用量不折算为 API 费用。')
  const text = lines.join('\r\n') + '\r\n'
  if (Buffer.byteLength(text) > 1_500_000) throw Error('报告过大，请减少选项')
  return { text, digest: digest(text), hidden }
}

export function reportDirectory(home: string, create = false) {
  const base = rootPath(home),
    dir = join(base, 'reports')
  if (!lstatSync(dir, { throwIfNoEntry: false }) && create) mkdirSync(dir, { mode: 0o700 })
  const stat = lstatSync(dir, { throwIfNoEntry: false })
  if (!stat?.isDirectory() || stat.isSymbolicLink() || realpathSync.native(dir) !== dir)
    throw Error('报告目录不可用，已阻止写入链接或其他位置')
  return dir
}

export function saveReport(home: string, run: Run, scope: ReportScope, expected: string) {
  const preview = previewReport(run, scope)
  if (preview.digest !== expected) throw Error('报告已变化，请重新预览后保存')
  return writeExport(home, preview.text, 'OmniTeam-')
}

export function saveAnswer(home: string, run: Run) {
  if (run.stage !== 'done' || !run.result.trim()) throw Error('只可保存已完成任务的答复')
  checkExport(run.result)
  if (
    /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F-\x9F\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/.test(run.result)
  )
    throw Error('结果含不可见控制字符，请先核对原文')
  return writeExport(home, run.result, 'OmniTeam-Result-')
}

// Only this process picks the destination, filename and content.
function writeExport(home: string, text: string, prefix: string) {
  const dir = reportDirectory(home, true)
  const name = prefix + new Date().toISOString().slice(0, 10) + '-' + randomUUID().slice(0, 8) + '.txt'
  const file = join(dir, name)
  const fd = openSync(file, 'wx', 0o600)
  try {
    try {
      writeFileSync(fd, text, 'utf8')
    } finally {
      closeSync(fd)
    }
    if (readFileSync(file, 'utf8') !== text) throw Error('导出核对失败')
  } catch {
    try {
      unlinkSync(file)
    } catch {}
    throw Error('未能完整保存，请检查磁盘空间')
  }
  return name
}
