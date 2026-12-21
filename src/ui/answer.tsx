import { Fragment, type ReactNode } from 'react'

// Model output is untrusted. Support a small reading subset using React text nodes.
// Links, images and HTML remain literal. File diffs and clipboard copies use the source.
function inline(text: string) {
  const parts: ReactNode[] = []
  const marks = /\x60([^\x60\n]+)\x60|\*\*([^*\n]+)\*\*/g
  let i = 0
  for (const m of text.matchAll(marks)) {
    parts.push(text.slice(i, m.index))
    parts.push(m[1] ? <code key={m.index}>{m[1]}</code> : <strong key={m.index}>{m[2]}</strong>)
    i = m.index + m[0].length
  }
  parts.push(text.slice(i))
  return parts
}

const bullet = /^(?:[-+*]|(\d{1,6})[.)])\s+(.+)$/
const title = /^(#{1,6})\s+(.+)$/
const fence = /^\x60{3}([\w#+.-]*)\s*$/
function cells(line: string) {
  if (!line.includes('|') || line.includes('\\|') || line.includes('\x60')) return []
  const row = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|')
  return row.length >= 2 && row.length <= 16 ? row.map((c) => c.trim()) : []
}
function tableAt(lines: string[], i: number) {
  if (!lines[i]?.includes('|') || !lines[i + 1]?.includes('-')) return
  const row = cells(lines[i])
  const rule = cells(lines[i + 1])
  if (row.length && row.length === rule.length && rule.every((c) => /^:?-{3,}:?$/.test(c))) return row
}
export function Answer({ text, copyCode }: { text: string; copyCode?: (body: string) => ReactNode }) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const start = i
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    const code = fence.exec(line)
    if (code) {
      let end = i + 1
      while (end < lines.length && !/^\x60{3}\s*$/.test(lines[end])) end++
      if (end === lines.length) {
        blocks.push(<p key={i}>{lines.slice(i).join('\n')}</p>)
        break
      }
      const body = lines.slice(i + 1, end).join('\n')
      blocks.push(
        <section className="answer-snippet" key={i}>
          <div className="row">
            <span className="fill">{code[1] || '代码'}</span>
            {copyCode?.(body)}
          </div>
          <pre dir="ltr" tabIndex={0}>
            <code>{body}</code>
          </pre>
        </section>,
      )
      i = end + 1
      continue
    }
    const heading = title.exec(line)
    if (heading) {
      const Tag = heading[1].length === 1 ? 'h3' : 'h4'
      blocks.push(<Tag key={i}>{inline(heading[2])}</Tag>)
      i++
      continue
    }
    const columns = tableAt(lines, i)
    if (columns) {
      const rows: string[][] = []
      i += 2
      while (i < lines.length) {
        const row = cells(lines[i])
        if (row.length !== columns.length) break
        rows.push(row)
        i++
      }
      blocks.push(
        <div className="answer-table" key={start} tabIndex={0}>
          <table>
            <thead>
              <tr>
                {columns.map((value, n) => (
                  <th scope="col" key={n}>
                    {inline(value)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, m) => (
                <tr key={m}>
                  {row.map((value, n) => (
                    <td key={n}>{inline(value)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }
    const item = bullet.exec(line)
    if (item) {
      const Tag = item[1] ? 'ol' : 'ul'
      const items: ReactNode[] = []
      while (i < lines.length) {
        const next = bullet.exec(lines[i])
        if (!next || !!next[1] !== !!item[1]) break
        items.push(
          <li key={i} value={next[1] ? Number(next[1]) : undefined}>
            {inline(next[2])}
          </li>,
        )
        i++
      }
      blocks.push(<Tag key={start}>{items}</Tag>)
      continue
    }
    i++
    while (
      i < lines.length &&
      lines[i].trim() &&
      !title.test(lines[i]) &&
      !bullet.test(lines[i]) &&
      !fence.test(lines[i]) &&
      !tableAt(lines, i)
    )
      i++
    blocks.push(
      <p key={start}>
        {lines.slice(start, i).map((s, n) => (
          <Fragment key={n}>
            {n > 0 && '\n'}
            {inline(s)}
          </Fragment>
        ))}
      </p>,
    )
  }
  return (
    <article
      className={
        'answer' + (blocks.length === 1 && text.length <= 60 && !text.includes('\n') ? ' concise' : '')
      }
      dir="auto"
    >
      {blocks}
    </article>
  )
}
