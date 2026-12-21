import { useEffect, useRef, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Eye, FolderSearch, Search, X } from 'lucide-react'
import { live, stageNames, type Snapshot, type TaskPreview, type TaskSummary } from '../shared'
import { act, Copy } from './common'
import { Answer } from './answer'

const filters = [
  ['all', '全部'],
  ['pending', '待处理'],
  ['done', '已完成'],
  ['failed', '未完成'],
] as const
const size = 20

function Preview({ project, item }: { project: string; item: TaskSummary }) {
  const [task, set] = useState<TaskPreview>()
  const [error, fail] = useState('')
  useEffect(() => {
    let stale = false
    void act('taskPreview', { project, runId: item.id }).then(
      (value) => {
        if (!stale) set(value)
      },
      () => {
        if (!stale) fail('无法打开预览，请重新查看任务。')
      },
    )
    return () => {
      stale = true
    }
  }, [project, item.id, item.stage])
  return (
    <section className="task-preview" aria-label="任务预览">
      {error ? (
        <p role="alert">{error}</p>
      ) : !task ? (
        <small>正在读取…</small>
      ) : (
        <>
          <div className="row preview-head">
            <strong className="fill">
              {task.result ? (task.stage === 'done' ? '交付结果' : '审核稿 · 未写入') : '完整目标'}
            </strong>
            <Copy text={task.result || task.goal} label={task.result ? '复制答复' : '复制目标'} />
          </div>
          <div className="preview-copy wrap" tabIndex={0} dir="auto">
            {task.result ? <Answer text={task.result} /> : task.goal}
          </div>
          {task.result && (
            <details>
              <summary>查看完整目标</summary>
              <p className="wrap" dir="auto">
                {task.goal}
              </p>
            </details>
          )}
        </>
      )}
    </section>
  )
}

function TaskDate({ at }: { at: number }) {
  const d = new Date(at)
  const now = new Date()
  const localDay = (x: Date) => Date.UTC(x.getFullYear(), x.getMonth(), x.getDate())
  const days = (localDay(now) - localDay(d)) / 86400000
  return (
    <time dateTime={d.toISOString()} title={d.toLocaleString('zh-CN', { hour12: false })}>
      {days === 0
        ? d.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })
        : days === 1
          ? '昨天'
          : d.toLocaleDateString('zh-CN', {
              year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
              month: 'numeric',
              day: 'numeric',
            })}
    </time>
  )
}

function TaskTitle({ item }: { item: TaskSummary }) {
  const hit = item.match
  const clean = (s: string) => (hit?.inResult ? s.replace(/\*\*|`/g, '').replace(/^#{1,6}\s+/, '') : s)
  const excerpt = hit && (
    <>
      {clean(hit.before.split(/\r?\n/).at(-1) || '')}
      <mark>{hit.text}</mark>
      {clean(hit.after.split(/\r?\n/)[0])}
    </>
  )
  return (
    <span className="item-title">
      <span dir="auto">{hit && !hit.inResult ? excerpt : item.spec.goal}</span>
      {hit?.inResult && (
        <small dir="auto">
          <span>结果</span> {excerpt}
        </small>
      )}
    </span>
  )
}

export function TaskList({
  s,
  full,
  visible,
  request,
  browse,
  open,
  close,
}: {
  s: Snapshot
  full: boolean
  visible: boolean
  request: number
  browse: () => void
  open: (id: string) => void
  close: () => void
}) {
  const [query, set] = useState('')
  const [filter, choose] = useState('all')
  const [offset, page] = useState(0)
  const [items, update] = useState<TaskSummary[]>()
  const [error, warn] = useState('')
  const [cursor, highlight] = useState(-1)
  const [peek, preview] = useState('')
  const [retry, reload] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const openWhenReady = useRef(false)
  const search = full && visible && (!!query.trim() || filter !== 'all' || !!offset)
  const records = search ? items : s.history
  const rows = full
    ? records?.slice(0, size)
    : s.history.filter((item) => item.id !== s.run?.id).slice(0, 4)
  const stage = s.run && (live(s.run.stage) ? 'active' : s.run.stage)
  const previewOnly = (id: string) => (s.busy || !!s.connecting) && id !== s.run?.id
  const toggle = (id: string) => preview(peek === id ? '' : id)
  const follow = (id: string) => (previewOnly(id) ? toggle(id) : open(id))
  const reset = () => {
    openWhenReady.current = false
    page(0)
    preview('')
    highlight(-1)
    update(undefined)
    warn('')
  }
  const resetFilters = () => {
    reset()
    choose('all')
    set('')
    input.current?.focus()
  }
  useEffect(() => {
    if (!full || !visible) return
    const field = input.current!
    field.focus({ preventScroll: true })
    field.select()
    field.closest('main')?.scrollTo(0, 0)
  }, [full, visible, request])
  useEffect(() => {
    preview('')
    highlight(-1)
    if (full && visible) input.current?.closest('main')?.scrollTo(0, 0)
  }, [full, visible, query, filter, offset])
  useEffect(() => {
    if (!search) {
      update(undefined)
      return
    }
    let current = true
    warn('')
    const id = setTimeout(
      () => {
        void act('search', { project: s.projectId, text: query.trim(), filter, offset }).then(
          (rows) => {
            if (current) update(rows)
          },
          () => {
            if (current) warn('暂时无法搜索任务')
          },
        )
      },
      query ? 110 : 0,
    )
    return () => {
      current = false
      clearTimeout(id)
    }
  }, [search, s.projectId, query, filter, offset, stage, s.history[0]?.id, retry])
  // Typing a query and pressing Enter can be faster than the local search.
  // Only follow the result while this exact search still has keyboard focus.
  useEffect(() => {
    if (!openWhenReady.current) return
    if (!search || error || document.activeElement !== input.current) {
      openWhenReady.current = false
      return
    }
    if (!rows) return
    openWhenReady.current = false
    if (rows.length) follow(rows[0].id)
  })
  useEffect(() => {
    if (!full || !visible) return
    const escape = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        e.isComposing ||
        document.querySelector('dialog[open],.show-rail')
      )
        return
      e.preventDefault()
      if (peek) {
        preview('')
        input.current?.focus({ preventScroll: true })
      } else if (query || filter !== 'all' || offset) resetFilters()
      else close()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  })
  if (!visible || (!full && !rows?.length)) return null
  const move = (n: number) => {
    reset()
    page(n)
    input.current?.focus({ preventScroll: true })
    input.current?.closest('main')?.scrollTo(0, 0)
  }
  return (
    <section
      className={'tasks' + (full ? ' task-browser' : ' recent-tasks')}
      aria-label={full ? '项目任务列表' : '最近任务'}
    >
      <div className="row task-list-heading">
        {full ? <h1 className="fill">任务列表</h1> : <h2 className="fill">最近任务</h2>}
        {full ? (
          <button className="bare close-tasks" aria-label="关闭" onClick={close} title="返回 · Esc">
            <X />
            返回
          </button>
        ) : (
          <button className="bare" onClick={browse}>
            查看全部 <ArrowRight />
          </button>
        )}
      </div>
      {full && (
        <div className="list-bar">
          <div className="find-task row">
            <Search />
            <input
              ref={input}
              aria-label="搜索任务与交付结果"
              type="search"
              placeholder="搜索目标或交付内容"
              value={query}
              maxLength={200}
              onBlur={() => {
                openWhenReady.current = false
              }}
              onChange={(e) => {
                reset()
                set(e.target.value)
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (e.repeat) return
                  if (rows?.length) follow((rows[cursor] || rows[0]).id)
                  else if (search && !rows && !error) openWhenReady.current = true
                } else if (rows?.length && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
                  e.preventDefault()
                  const next =
                    e.key === 'ArrowUp'
                      ? cursor <= 0
                        ? rows.length - 1
                        : cursor - 1
                      : (cursor + 1) % rows.length
                  highlight(next)
                  document.getElementById('task-' + rows[next].id)?.scrollIntoView({ block: 'nearest' })
                }
              }}
            />
          </div>
          <div className="row filters">
            {filters.map(([key, name]) => (
              <button
                key={key}
                aria-pressed={filter === key}
                className={filter === key ? 'active' : 'bare'}
                onClick={() => {
                  if (filter === key && !offset) return
                  reset()
                  choose(key)
                }}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
      )}
      {full && s.busy && <p className="preview-hint">团队正在工作，可以预览其他任务的答复。</p>}
      {search && error ? (
        <div className="notice" role="alert">
          {error} <button onClick={() => reload((n) => n + 1)}>重试</button>
        </div>
      ) : !rows ? (
        <p role="status">搜索中…</p>
      ) : !rows.length ? (
        <div className="task-empty" role="status">
          <FolderSearch />
          <strong>{search ? '没有匹配的任务' : '这个项目还没有任务'}</strong>
          {search ? (
            <button className="bare" onClick={resetFilters}>
              清除筛选
            </button>
          ) : (
            <button onClick={close}>返回工作台</button>
          )}
        </div>
      ) : (
        rows.map((item, i) => {
          const active = s.run?.id === item.id
          const waiting = item.stage === 'approval'
          const expanding = peek === item.id
          const stage =
            active && s.run?.paused
              ? '已暂停'
              : active && s.run?.shelving
                ? '暂存中'
                : stageNames[item.stage]
          const label = previewOnly(item.id)
            ? '预览'
            : waiting
              ? '核对文件'
              : item.pending
                ? '查看断点'
                : live(item.stage)
                  ? '查看进度'
                  : item.stage === 'done'
                    ? '查看结果'
                    : '查看记录'
          return (
            <div
              className={
                'task-entry' + (cursor === i ? ' pointed' : '') + (expanding ? ' expanded' : '')
              }
              key={item.id}
            >
              <div className="row task-line">
                <button
                  className="bare task-open"
                  id={'task-' + item.id}
                  title={item.spec.goal}
                  onClick={() => follow(item.id)}
                >
                  <span className={'list-state ' + item.stage}>
                    <i className="dot" />
                    {stage}
                  </span>
                  <TaskTitle item={item} />
                  {item.files > 0 && <small className="file-count">{item.files} 个文件</small>}
                  <TaskDate at={item.created} />
                  <span
                    className={'open-label' + (item.pending || live(item.stage) ? ' actionable' : '')}
                  >
                    {label}
                    <ChevronRight />
                  </span>
                </button>
                {!previewOnly(item.id) && !live(item.stage) && (
                  <button
                    className="bare icon peek"
                    aria-expanded={expanding}
                    aria-label={'预览 ' + item.spec.goal.slice(0, 48)}
                    title={expanding ? '收起预览' : '快速预览'}
                    onClick={() => toggle(item.id)}
                  >
                    <Eye />
                  </button>
                )}
              </div>
              {expanding && <Preview project={s.projectId} item={item} />}
            </div>
          )
        })
      )}
      {full && records && (records.length > size || offset > 0) && (
        <div className="row pagination">
          <button disabled={!offset} onClick={() => move(offset - size)}>
            <ChevronLeft />
            上一页
          </button>
          <small>第 {1 + offset / size} 页</small>
          <button disabled={records.length <= size} onClick={() => move(offset + size)}>
            下一页
            <ChevronRight />
          </button>
        </div>
      )}
    </section>
  )
}
