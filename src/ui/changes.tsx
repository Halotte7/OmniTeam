import { useMemo, useRef, useState } from 'react'
import { diffLines } from 'diff'
import { ChevronRight, ChevronDown, FileCode2, List } from 'lucide-react'
import type { Change, Run } from '../shared'
import { member } from './common'

function Delta({
  change: c,
  name,
  expanded,
  toggle,
}: {
  change: Change
  name: string
  expanded: boolean
  toggle: () => void
}) {
  const changes = useMemo(
    () => diffLines(c.before ?? '', c.content, { timeout: 100, maxEditLength: 3000 }),
    [c.before, c.content],
  )
  const added = changes?.reduce((n, d) => n + (d.added ? d.count : 0), 0)
  const removed = changes?.reduce((n, d) => n + (d.removed ? d.count : 0), 0)
  return (
    <div className="delta">
      <button onClick={toggle} aria-expanded={expanded} title={'提交人 · ' + name}>
        {expanded ? <ChevronDown /> : <ChevronRight />}
        <FileCode2 />
        <bdi className="fill">{c.path}</bdi>
        <small>{c.before === null ? '新增' : '修改'}</small>
        {!!added && (
          <span className="added-count" aria-label={'新增 ' + added + ' 行'}>
            +{added}
          </span>
        )}
        {!!removed && (
          <span className="removed-count" aria-label={'移除 ' + removed + ' 行'}>
            −{removed}
          </span>
        )}
      </button>
      {expanded && (
        <pre tabIndex={0} dir="ltr">
          {changes
            ? changes.map((d, i) => (
                <span key={i} className={d.added ? 'added' : d.removed ? 'removed' : ''}>
                  {d.value
                    .split('\n')
                    .map((line, n, parts) =>
                      n === parts.length - 1 && !line
                        ? ''
                        : (d.added ? '+ ' : d.removed ? '− ' : '  ') + line + '\n',
                    )
                    .join('')}
                </span>
              ))
            : '原文\n' + (c.before ?? '') + '\n\n提案\n' + c.content}
        </pre>
      )}
    </div>
  )
}

export function Changes({ r }: { r: Run }) {
  const [folded, set] = useState<string[]>([])
  const list = useRef<HTMLDivElement>(null)
  const jump = (index: number) => {
    const path = r.changes[index]?.path
    if (!path) return
    set((old) => old.filter((p) => p !== path))
    requestAnimationFrame(() => {
      const button = list.current?.children[index]?.querySelector('button')
      button?.scrollIntoView({ block: 'start' })
      button?.focus({ preventScroll: true })
    })
  }
  return (
    <>
      {r.changes.length > 1 && (
        <div className="file-tools row">
          <List />
          <select
            className="fill"
            value=""
            aria-label="定位文件"
            onChange={(e) => jump(Number(e.target.value))}
          >
            <option value="" disabled>
              跳转到文件 · 共 {r.changes.length} 个
            </option>
            {r.changes.map((c, i) => (
              <option value={i} key={c.path}>
                {i + 1}. {c.path}
              </option>
            ))}
          </select>
          <button
            className="bare"
            onClick={() => set(folded.length ? [] : r.changes.map((c) => c.path))}
          >
            {folded.length ? '全部展开' : '全部收起'}
          </button>
        </div>
      )}
      <div ref={list}>
        {r.changes.map((c) => (
          <Delta
            key={c.path}
            change={c}
            name={member(r, c.author)}
            expanded={!folded.includes(c.path)}
            toggle={() =>
              set((old) => (old.includes(c.path) ? old.filter((p) => p !== c.path) : [...old, c.path]))
            }
          />
        ))}
      </div>
    </>
  )
}
