import { useMemo, useState } from 'react'
import { maxRecall, memoryLimit, rankMemory, recallMemory } from '../core/retrieval'
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  Pencil,
  Plus,
  Search,
  Trash2,
  FolderOpen,
  Check,
  History,
} from 'lucide-react'
import {
  noteKinds,
  shareableNotes,
  notesFor,
  type NoteKind,
  type Project,
  type ProjectNote,
  type RequestSpec,
  type Run,
  type Snapshot,
} from '../shared'
import { act, currentProject, Modal } from './common'
import { TaskPanel } from './task-panel'

const saveMemory = (p: Project, edit: object) =>
  act('memory', { project: p.id, version: p.memoryVersion ?? 0, edit })
const kinds = Object.entries(noteKinds) as [NoteKind, string][]
function Kind({ kind, onChange }: { kind: NoteKind; onChange: (k: NoteKind) => void }) {
  return (
    <select aria-label="记忆类别" value={kind} onChange={(e) => onChange(e.target.value as NoteKind)}>
      {kinds.map(([key, label]) => (
        <option key={key} value={key}>
          {label}
        </option>
      ))}
    </select>
  )
}

export function Suggestion({ s, r }: { s: Snapshot; r: Run }) {
  const [kind, setKind] = useState<NoteKind>('fact')
  const [busy, setBusy] = useState(false)
  const [manual, setManual] = useState(true)
  const p = currentProject(s)
  if (!r.memory?.trim()) return null
  const saved = p.notes?.find((n) => n.source === r.id || n.text === r.memory?.trim())
  return (
    <section className="suggestion">
      <div className="row">
        <BookOpen size={16} />
        <strong>项目记忆建议</strong>
        {saved && (
          <small>
            <Check size={12} /> {saved.archived ? '已归档' : '已保存'}
          </small>
        )}
      </div>
      <p>{r.memory}</p>
      {r.stage === 'done' && !saved && (
        <>
          <div className="row">
            <Kind kind={kind} onChange={setKind} />
            <button
              disabled={busy || s.busy}
              onClick={async () => {
                setBusy(true)
                try {
                  await saveMemory(p, { action: 'create', source: r.id, text: r.memory, kind, manual })
                } finally {
                  setBusy(false)
                }
              }}
            >
              加入项目记忆
            </button>
          </div>
          <Sharing manual={manual} set={setManual} />
        </>
      )}
    </section>
  )
}

function Sharing({ manual, set }: { manual: boolean; set: (v: boolean) => void }) {
  return (
    <label className="row only-manual">
      <input type="checkbox" checked={manual} onChange={(e) => set(e.target.checked)} />
      新任务默认不共享，按需勾选
    </label>
  )
}
export function MemoryPicker({
  p,
  spec,
  save,
  close,
}: {
  p: Project
  spec: RequestSpec
  save: (o: Partial<RequestSpec>) => void
  close: () => void
}) {
  const hits = useMemo(() => recallMemory(p, spec), [p, spec.goal, spec.selected])
  const candidates = shareableNotes(p)
  const notes = [
    ...hits.flatMap((h) => candidates.filter((n) => n.id === h.id)),
    ...candidates.filter((n) => !hits.some((h) => h.id === n.id)),
  ]
  const [smart, setSmart] = useState(spec.useMemory && !!spec.smartMemory)
  const [ids, setIds] = useState(() => notesFor(p, spec).map((n) => n.id))
  const choose = (selection: string[]) => {
    setSmart(false)
    setIds(selection)
  }
  const defaults = hits.filter((h) => h.selected).map((h) => h.id)
  const overflow = hits.filter((h) => !h.selected).length
  const chars =
    notes
      .filter((n) => ids.includes(n.id))
      .reduce((sum, n) => sum + n.text.length + (n.id === 'brief' ? 0 : n.title.length + 2), 0) +
    Math.max(0, ids.length - 1)
  return (
    <TaskPanel name="本轮共享记忆" close={close}>
      <div className="row modes recall-mode">
        <button
          className={smart ? 'active' : ''}
          aria-pressed={smart}
          onClick={() => {
            setSmart(true)
            setIds(defaults)
          }}
        >
          智能匹配
        </button>
        <button className={!smart ? 'active' : ''} aria-pressed={!smart} onClick={() => setSmart(false)}>
          手动选择
        </button>
      </div>
      <p>
        {smart
          ? '保留项目笔记和常用约束，按目标与文件名补充至多 ' +
            maxRecall +
            ' 条记忆。编号不符或匹配较弱的内容可手动勾选。'
          : '仅共享已选条目。切回智能匹配后，会随任务目标自动调整。'}
      </p>
      <div className="row note-tools">
        <button className="bare" onClick={() => choose(notes.filter((n) => !n.manual).map((n) => n.id))}>
          仅常用
        </button>
        <button className="bare" onClick={() => choose(notes.map((n) => n.id))}>
          全选
        </button>
        <button className="bare" onClick={() => choose([])}>
          清空
        </button>
        <div className="fill" />
        <small>{chars.toLocaleString()} / 10,000 字符</small>
      </div>
      {smart && overflow > 0 && <small>另有 {overflow} 条相关记忆因数量或长度限制未选中。</small>}
      {chars > memoryLimit && <small className="notice">超出共享上限，请取消部分勾选。</small>}
      <div className="note-options">
        {notes.map((n) => (
          <label className="row" key={n.id}>
            <input
              type="checkbox"
              checked={ids.includes(n.id)}
              onChange={(e) => choose(e.target.checked ? [...ids, n.id] : ids.filter((k) => k !== n.id))}
            />
            <span className="fill">
              <small>
                {n.title}
                {n.manual
                  ? ' · 按需共享'
                  : hits.find((h) => h.id === n.id) && (
                      <span className="recall-reason">{hits.find((h) => h.id === n.id)?.reason}</span>
                    )}
              </small>
              <span className="wrap">{n.text}</span>
            </span>
          </label>
        ))}
      </div>
      <div className="row end">
        <button onClick={close}>取消</button>
        <button
          className="primary"
          disabled={chars > memoryLimit}
          onClick={() => {
            save({
              useMemory: smart || ids.length > 0,
              smartMemory: smart,
              memoryIds: smart ? undefined : ids,
            })
            close()
          }}
        >
          {ids.length ? '使用 ' + ids.length + ' 条记忆' : smart ? '随目标匹配' : '本轮不共享记忆'}
        </button>
      </div>
    </TaskPanel>
  )
}

export function Memory({ s, openRun }: { s: Snapshot; openRun: (id: string) => void }) {
  const p = currentProject(s)
  const [brief, setBrief] = useState(p.memory)
  const [draft, edit] = useState<{ id?: string; kind: NoteKind; text: string; manual?: boolean }>()
  const [remove, confirm] = useState<ProjectNote>()
  const [archive, show] = useState(false)
  const [query, filter] = useState('')
  const [kind, change] = useState('')
  const [saving, setSaving] = useState(false)
  const notes = p.notes ?? []
  const { visible, reasons } = useMemo(() => {
    const eligible = notes.filter((n) => n.archived === archive)
    const search = query.normalize('NFKC').toLowerCase().trim()
    const ranked = search ? rankMemory(eligible, search) : []
    const direct = eligible.filter((n) => n.text.normalize('NFKC').toLowerCase().includes(search))
    const related = ranked.filter((h) => !direct.includes(h.note))
    const reasons = new Map(related.map((h) => [h.note.id, h.reason]))
    return {
      visible: [...direct, ...related.map((h) => h.note)].filter((n) => !kind || n.kind === kind),
      reasons,
    }
  }, [p.notes, kind, query, archive])
  const disabled = s.busy || saving
  const submit = async (op: object) => {
    if (disabled) return
    setSaving(true)
    try {
      await saveMemory(p, op)
      edit(undefined)
      confirm(undefined)
    } finally {
      setSaving(false)
    }
  }
  return (
    <div className="settings knowledge">
      <div className="row settings-title">
        <h1>项目记忆</h1>
        <div className="fill" />
        <button className="primary" disabled={disabled} onClick={() => edit({ kind: 'fact', text: '' })}>
          <Plus />
          新增记忆
        </button>
      </div>
      <p>智能匹配会保留项目笔记和常用约束，按目标检索其他条目。按需共享的内容须单独勾选。</p>
      <section className="brief">
        <div className="row">
          <BookOpen size={16} />
          <strong>项目笔记</strong>
          <div className="fill" />
          <small>{brief.length} / 5,000</small>
        </div>
        <textarea
          aria-label={p.name}
          rows={3}
          maxLength={5000}
          value={brief}
          spellCheck={false}
          placeholder="写下团队需要长期了解的背景、目标或约定。请勿填写密钥。"
          onChange={(e) => setBrief(e.target.value)}
        />
        <div className="row">
          <button className="bare" title={p.root} onClick={() => act('reveal')}>
            <FolderOpen />
            {p.name}
          </button>
          <div className="fill" />
          {brief !== p.memory && (
            <button className="bare" onClick={() => setBrief(p.memory)}>
              还原
            </button>
          )}
          <button
            disabled={disabled || brief === p.memory}
            className={brief === p.memory ? 'bare' : 'primary'}
            onClick={() => submit({ action: 'brief', text: brief })}
          >
            {brief === p.memory ? '已同步' : '保存记忆'}
          </button>
        </div>
      </section>
      <div className="row notes-header">
        <button className="bare" aria-pressed={!archive} onClick={() => show(false)}>
          在用 {notes.filter((n) => !n.archived).length}
        </button>
        <button className="bare" aria-pressed={archive} onClick={() => show(true)}>
          已归档 {notes.filter((n) => n.archived).length}
        </button>
        <div className="fill" />
        <label className="row">
          <Search size={15} />
          <input
            type="search"
            aria-label="搜索记忆"
            placeholder="搜索记忆"
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
        </label>
        <select aria-label="筛选记忆类别" value={kind} onChange={(e) => change(e.target.value)}>
          <option value="">全部类别</option>
          {kinds.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </div>
      {!visible.length && (
        <p className="notes-empty">
          {query || kind
            ? '没有符合条件的记忆。'
            : archive
              ? '这里还没有已归档的条目。'
              : '可以在这里记录决策、事实、约束或术语，也可以从交付结果采纳审核建议。'}
        </p>
      )}
      {visible.map((n) => {
        const source = s.history.find((r) => r.id === n.source)
        return (
          <article className="note-entry" key={n.id}>
            <div className="row">
              <span className={'note-label ' + n.kind}>{noteKinds[n.kind]}</span>
              <small>{new Date(n.updated).toLocaleDateString('zh-CN')}</small>
              {n.manual && <small>按需共享</small>}
              {reasons.has(n.id) && <small className="recall-reason">相关 · {reasons.get(n.id)}</small>}
              <div className="fill" />
              {!archive && (
                <button
                  className="bare icon"
                  disabled={disabled}
                  aria-label="编辑记忆"
                  title="编辑"
                  onClick={() => edit({ id: n.id, kind: n.kind, text: n.text, manual: !!n.manual })}
                >
                  <Pencil />
                </button>
              )}
              <button
                className="bare icon"
                disabled={disabled}
                title={archive ? '恢复记忆' : '归档记忆'}
                onClick={() => submit({ action: 'archive', id: n.id, archived: !archive })}
              >
                {archive ? <ArchiveRestore /> : <Archive />}
              </button>
              {archive && (
                <button
                  className="bare icon"
                  disabled={disabled}
                  title="删除记忆"
                  onClick={() => confirm(n)}
                >
                  <Trash2 />
                </button>
              )}
            </div>
            <div className="wrap">{n.text}</div>
            {n.source && (
              <button
                className="bare note-source"
                title={source?.spec.goal || '尝试打开原任务'}
                disabled={disabled || !!s.connecting}
                onClick={() => openRun(n.source!)}
                aria-label="打开记忆来源"
              >
                <History size={12} />
                <span>
                  来自审核{n.revised ? ' · 已编辑' : ''}　
                  {source?.spec.goal || '任务 ' + n.source.slice(0, 8)}
                </span>
              </button>
            )}
          </article>
        )
      })}
      {draft && (
        <Modal name={draft.id ? '编辑记忆' : '新增记忆'} close={() => !saving && edit(undefined)}>
          <label>
            类别
            <Kind kind={draft.kind} onChange={(kind) => edit({ ...draft, kind })} />
          </label>
          <label>
            内容
            <textarea
              aria-label="记忆内容"
              autoFocus
              rows={5}
              maxLength={2000}
              placeholder="一条清楚、可核对的项目记忆"
              value={draft.text}
              onChange={(e) => edit({ ...draft, text: e.target.value })}
            />
          </label>
          {draft.kind === 'term' && (
            <small>用「PV = 光伏」或「地源热泵（GSHP）」定义别名，智能匹配可双向查找。</small>
          )}
          <Sharing manual={!!draft.manual} set={(manual) => edit({ ...draft, manual })} />
          <div className="row">
            <small>{draft.text.length} / 2,000</small>
            <div className="fill" />
            <button onClick={() => edit(undefined)} disabled={saving}>
              取消
            </button>
            <button
              disabled={!draft.text.trim() || disabled}
              className="primary"
              onClick={async () => {
                const adding = !draft.id
                await submit({ action: adding ? 'create' : 'update', ...draft })
                if (adding) {
                  show(false)
                  filter('')
                  change('')
                }
              }}
            >
              保存条目
            </button>
          </div>
        </Modal>
      )}
      {remove && (
        <Modal name="删除这条记忆？" close={() => !saving && confirm(undefined)}>
          <p className="wrap">{remove.text}</p>
          <p>删除无法撤销。已经产生的历史任务和报告不受影响。</p>
          <div className="row end">
            <button disabled={saving} onClick={() => confirm(undefined)}>
              取消
            </button>
            <button
              disabled={disabled}
              className="danger"
              onClick={() => submit({ action: 'delete', id: remove.id })}
            >
              确认删除
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
