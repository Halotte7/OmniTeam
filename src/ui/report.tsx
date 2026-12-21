import { useEffect, useState } from 'react'
import { CircleCheck, Download, FolderOpen, ShieldCheck } from 'lucide-react'
import { summaryOnly, type Run, type ReportPreview, type ReportScope } from '../shared'
import { act, Modal, Copy } from './common'

export function SaveAnswer({ runId }: { runId: string }) {
  const [file, saved] = useState('')
  const [saving, pending] = useState(false)
  if (file)
    return (
      <button
        className="bare"
        title={'已保存并核对 · ' + file}
        onClick={() => act('showReports')}
        aria-label="打开结果目录"
      >
        <FolderOpen />
        <span role="status">已保存 · 打开目录</span>
      </button>
    )
  return (
    <button
      className="bare"
      title="仅将答复原文保存为本机 TXT，文件保存在应用数据的 reports 目录"
      disabled={saving}
      onClick={async () => {
        if (saving) return
        pending(true)
        try {
          saved(await act('saveAnswer', { runId }))
        } finally {
          pending(false)
        }
      }}
    >
      <Download />
      {saving ? '正在保存' : '保存结果'}
    </button>
  )
}

export function ReportDialog({ r, close }: { r: Run; close: () => void }) {
  const [scope, setScope] = useState<ReportScope>(summaryOnly)
  const [preview, setPreview] = useState<ReportPreview>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState('')
  const options: [keyof ReportScope, string, boolean][] = [
    ['goal', '任务目标', true],
    ['result', '审核答复', !!r.result],
    ['messages', '成员交接', r.events.some((e) => e.kind === 'message')],
    ['paths', '文件名', !!r.changes.length],
    ['models', '模型名称', !!r.calls],
  ]
  const personal = Object.values(scope).some(Boolean)
  useEffect(() => {
    let stale = false
    setPreview(undefined)
    setError('')
    act('previewReport', { runId: r.id, scope }).then(
      (data) => {
        if (!stale) setPreview(data)
      },
      (e) => {
        if (!stale) setError(e.message)
      },
    )
    return () => {
      stale = true
    }
  }, [r.id, r.stage, scope])
  const write = async () => {
    if (!preview || saving || saved) return
    setSaving(true)
    setError('')
    try {
      setSaved(await act('saveReport', { runId: r.id, scope, digest: preview.digest }))
    } catch (e) {
      setError(e instanceof Error ? e.message : '未能保存报告')
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal name="导出协作报告" close={close}>
      <div className="report-options">
        <div className="row">
          <ShieldCheck size={16} />
          <strong>默认只含协作统计与调用明细</strong>
        </div>
        <p>可选内容可能引用项目资料。请检查下方全文，确认后再保存或分享。</p>
        <div className="scope-grid">
          {options
            .filter(([, , enabled]) => enabled)
            .map(([key, title]) => (
              <label className="row" key={key}>
                <input
                  type="checkbox"
                  checked={scope[key]}
                  disabled={saving}
                  onChange={(e) => {
                    setPreview(undefined)
                    setSaved('')
                    setScope({ ...scope, [key]: e.target.checked })
                  }}
                />
                {title}
              </label>
            ))}
          {personal && (
            <button
              className="bare"
              disabled={saving}
              onClick={() => {
                setPreview(undefined)
                setSaved('')
                setScope(summaryOnly)
              }}
            >
              仅统计
            </button>
          )}
        </div>
      </div>
      <pre className="report-preview" aria-label="报告预览" tabIndex={0}>
        {preview?.text || (error ? '无法预览' : '正在生成预览…')}
      </pre>
      {!!preview?.hidden && <small className="muted">已隐藏 {preview.hidden} 段疑似敏感内容。</small>}
      {error && (
        <div className="notice" role="alert">
          {error}
        </div>
      )}
      {saved ? (
        <div className="row report-actions">
          <CircleCheck size={17} />
          <div className="fill" role="status">
            <b>已保存并核对</b>
            <small>{saved}</small>
          </div>
          <button onClick={() => act('showReports')}>
            <FolderOpen />
            打开目录
          </button>
        </div>
      ) : (
        <div className="row report-actions">
          <small className="fill">保存在应用数据的 reports 目录。删除任务不会移除导出的文件。</small>
          {preview && <Copy text={preview.text} label="复制全文" />}
          <button className="primary" onClick={write} disabled={!preview || saving}>
            <Download />
            {saving ? '正在保存' : '保存 TXT'}
          </button>
        </div>
      )}
    </Modal>
  )
}
