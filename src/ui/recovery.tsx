import { useEffect, useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { services, type RecoveryPreview, type Run, type Snapshot } from '../shared'
import { totals } from '../core/router'
import { act, Modal, usd } from './common'
import { SharedContent } from './compose'

export function ContinueRun({ s, r }: { s: Snapshot; r: Run }) {
  const [open, show] = useState(false)
  const [data, load] = useState<RecoveryPreview>()
  const [issue, warn] = useState('')
  const [posting, setPosting] = useState(false)
  const [revision, retry] = useState(0)
  const [additional, setAdditional] = useState<number>()
  const extendBy = r.recovery?.extendBy
  useEffect(() => {
    if (!open) return
    let stale = false
    warn('')
    load(undefined)
    if (extendBy && !additional) return
    act('previewRecovery', { runId: r.id, additional }).then(
      (p) => {
        if (!stale) load(p)
      },
      (e) => {
        if (!stale) warn(e.message)
      },
    )
    return () => {
      stale = true
    }
  }, [r.id, open, revision, additional, extendBy])
  const info = r.recovery
  if (!info) return null
  const close = () => {
    if (!posting) {
      show(false)
      setAdditional(undefined)
      load(undefined)
    }
  }
  const resume = async () => {
    if (!data || posting || (extendBy && !additional)) return
    setPosting(true)
    try {
      await act('recover', { runId: r.id, digest: data.digest, consent: true, additional })
      show(false)
    } catch (e) {
      warn(e instanceof Error ? e.message : '请重新预览')
      load(undefined)
    } finally {
      setPosting(false)
    }
  }
  const t = totals(r)
  const channels = s.profiles
    .filter((p) => r.authorizedModels?.includes(p.id))
    .map((p) => services[p.provider][1])
  return (
    <div className="recovery row">
      <div className="fill">
        <strong>已保存 {info.saved} 份回复</strong>
        <small>
          {info.reason ||
            (extendBy
              ? '已用完 ' + r.calls + ' 次授权。可手动追加，API 预算不变。'
              : '完成 ' +
                info.finishedJobs +
                ' / ' +
                r.jobs.length +
                ' 个子任务，剩余 ' +
                info.remaining +
                ' 次调用')}
        </small>
      </div>
      {!info.reason && (
        <button className="primary" disabled={!!s.connecting || s.busy} onClick={() => show(true)}>
          <RotateCcw />
          {extendBy ? '追加授权' : '从断点继续'}
        </button>
      )}
      {open && (
        <Modal name="确认续跑" close={close}>
          <div className="recovery-summary">
            <div>
              <small>已完成任务</small>
              <b>
                {info.finishedJobs}/{r.jobs.length}
              </b>
            </div>
            <div>
              <small>复用回复</small>
              <b>{info.saved}</b>
            </div>
            <div>
              <small>剩余调用</small>
              <b>{info.remaining}</b>
            </div>
          </div>
          {extendBy && (
            <section className="renewal">
              <label>
                追加调用次数
                <select
                  aria-label="追加调用次数"
                  disabled={posting}
                  value={additional ?? ''}
                  onChange={(e) => {
                    load(undefined)
                    warn('')
                    setAdditional(Number(e.target.value) || undefined)
                  }}
                >
                  <option value="">请选择次数</option>
                  {Array.from({ length: extendBy }, (_, i) => i + 1).map((n) => (
                    <option value={n} key={n}>
                      追加 {n} 次 · 总计 {r.calls + n} 次
                    </option>
                  ))}
                </select>
              </label>
              <p>
                已派发 {r.calls} 次。只提高本轮调用次数，API
                金额预算、连接和共享范围不变。重试和修订也会计入。
              </p>
            </section>
          )}
          <div>
            <h3>沿用本轮授权</h3>
            <p className="wrap">{r.spec.goal}</p>
            {r.models.map((m, i) => (
              <div className="recovery-model" key={i}>
                {m}
              </div>
            ))}
            <div className="recovery-note">
              {r.spec.budget
                ? 'API 预算 ' + usd(r.spec.budget) + '，已计入 ' + usd(t.spent) + '（含估算）。'
                : '不使用付费 API。'}
              {channels.includes('subscription') &&
                '请确认订阅账号和 CLI 权限，未收到回复的请求可能已计入用量。'}
              {r.spec.allowFiles ? '续跑后的文件改动均需手动批准。' : '只读任务。'}
            </div>
          </div>
          {data ? (
            <>
              <div className="recovery-note">
                仅重试未完成步骤。团队会按需再次接收已确认的上下文和成员成果。
              </div>
              {r.spec.reference && (
                <details>
                  <summary>上轮引用</summary>
                  <p className="wrap">{r.spec.reference.text}</p>
                </details>
              )}
              {(data.memory || !!data.files.length) && <SharedContent preview={data} />}
              {data.savedFiles.length > 0 && (
                <details className="review-saved">
                  <summary>已保存的文件草稿 · {data.savedFiles.length}</summary>
                  {data.savedFiles.map((f, i) => (
                    <div key={i}>
                      <strong>
                        #{f.sequence} · {f.path}
                      </strong>
                      <div className="excerpt">{f.content}</div>
                    </div>
                  ))}
                </details>
              )}
            </>
          ) : extendBy && !additional ? null : issue ? (
            <div role="alert" className="notice">
              {issue}
            </div>
          ) : (
            <p>正在核对原始输入与权限…</p>
          )}
          <div className="row end">
            <button disabled={posting} onClick={close}>
              取消
            </button>
            {issue ? (
              <button onClick={() => retry((n) => n + 1)}>重新核对</button>
            ) : (
              <button disabled={!data || posting} className="primary" onClick={resume}>
                {additional ? '批准追加 ' + additional + ' 次并续跑' : '确认续跑'}
              </button>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
