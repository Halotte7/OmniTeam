import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { stageNames, type Snapshot, type TaskSummary } from '../shared'
import { act, Modal } from './common'

const filters = [
  ['all', '全部'],
  ['approval', '待批准'],
  ['done', '已完成'],
  ['failed', '未完成'],
] as const
export function TaskSearch({
  s,
  close,
  open,
}: {
  s: Snapshot
  close: () => void
  open: (id: string) => void
}) {
  const [query, set] = useState('')
  const [filter, choose] = useState('all')
  const [items, update] = useState<TaskSummary[]>()
  const [error, warn] = useState('')
  useEffect(() => {
    let live = true
    update(undefined)
    warn('')
    const id = setTimeout(() => {
      void act('search', { project: s.projectId, text: query.trim(), filter }).then(
        (rows) => {
          if (live) update(rows)
        },
        () => {
          if (live) warn('搜索失败，请关闭后重试')
        },
      )
    }, 100)
    return () => {
      live = false
      clearTimeout(id)
    }
  }, [s.projectId, query, filter, s.run?.stage])
  return (
    <Modal name="搜索本项目任务" close={close}>
      <label className="row searchbox">
        <Search size={17} />
        <input
          autoFocus
          aria-label="搜索任务与交付结果"
          type="search"
          placeholder="搜索任务目标或交付结果"
          value={query}
          maxLength={200}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.nativeEvent.isComposing &&
              items?.[0] &&
              !s.busy &&
              !s.connecting
            )
              open(items[0].id)
          }}
        />
      </label>
      <div className="row filters">
        {filters.map(([id, name]) => (
          <button
            aria-pressed={id === filter}
            className={id === filter ? 'active' : 'bare'}
            key={id}
            onClick={() => choose(id)}
          >
            {name}
          </button>
        ))}
      </div>
      <div className="taskresults">
        {error ? (
          <p role="alert">{error}</p>
        ) : !items ? (
          <small>搜索中…</small>
        ) : !items.length ? (
          <p>没有找到匹配的任务</p>
        ) : (
          items.map((item) => (
            <button
              key={item.id}
              disabled={s.busy || !!s.connecting}
              className="taskresult"
              onClick={() => open(item.id)}
            >
              <span>{item.spec.goal}</span>
              <small>
                <i className={'dot ' + item.stage} />
                {stageNames[item.stage]}　
                {new Date(item.created).toLocaleString('zh-CN', { hour12: false })}
              </small>
            </button>
          ))
        )}
      </div>
      {s.busy || s.connecting ? (
        <small>当前操作结束后可切换任务。</small>
      ) : items?.length === 100 ? (
        <small>显示最近的 100 条匹配项，可输入更具体的关键词。</small>
      ) : null}
    </Modal>
  )
}
