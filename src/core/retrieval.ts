import type { Project, ProjectNote, RequestSpec } from '../shared'

export const maxRecall = 6
export const memoryLimit = 10000
export type Recall = {
  id: string
  reason: string
  selected: boolean
}

// Keep the same tokenizer in WebView and Node, including installations with
// different ICU dictionaries. No network, embedding service or persistent index.
const ignore = new Set(
  (
    'for and the are how from not this that into with use using only than have can must please ' +
    'in on at to of it is or if an as by we us me be been was do does did where which who what ' +
    'when should could would about will our any after before according your more need find ' +
    'project goal file files data add make give check update report create write test tests output ' +
    'src index txt json md csv html tsx js docs 项目 任务 团队 使用 一个 一下 进行 是否 需要 ' +
    '关于 确认 生成 当前 本次 文件 修改 检查 提供 添加 设计 内容 相关 完成 如何 方案 分析 根据 ' +
    '请问 我们 报告 数据 实现 处理 整理 格式 以及 其中 要求 给出 代码 采用 说明 结果 默认'
  ).split(' '),
)
const normalize = (text: string) => text.normalize('NFKC').toLowerCase().trim()
// Keep word boundaries for whole aliases and camel-case file names. The same
// normalization must run in the desktop renderer and the worker.
const splitNames = (value: string) =>
  value.replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/([a-z])([A-Z][a-z]{2})/g, '$1 $2')
const phrase = (s: string) => normalize(splitNames(s)).replace(/\s+/gu, ' ')
const latin = /[a-z0-9]/
function contains(text: string, term: string) {
  if (!term) return false
  for (let i = text.indexOf(term); i !== -1; i = text.indexOf(term, i + 1)) {
    if (latin.test(term[0]) && latin.test(text[i - 1] ?? '')) continue
    if (latin.test(term.at(-1)!) && latin.test(text[i + term.length] ?? '')) continue
    return true
  }
  return false
}
const asian = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u
// Preserve identifiers which token splitting would reduce to "号楼" or
// drop entirely. Multiple values of a single kind can be compared together.
function identifiers(text: string) {
  const labels = new Map<string, Set<string>>()
  for (const m of normalize(text).matchAll(
    /(?<![\da-z.])(\d{1,10})\s*号\s*(\p{Script=Han})|第\s*(\d{1,8})\s*([章节卷期版批册组页])|(?<![a-z0-9])([a-z]{1,16})[-_](\d{1,10})(?![a-z0-9])/gu,
  )) {
    const group = m[1] ? '号' + m[2] : m[3] ? '第' + m[4] : m[5] + '-'
    const id = m[1] ? m[1] + group : m[3] ? '第' + m[3] + m[4] : group + m[6]
    if (!labels.has(group)) labels.set(group, new Set())
    labels.get(group)!.add(id)
  }
  return labels
}
function conflicts(wanted: ReturnType<typeof identifiers>, actual: ReturnType<typeof identifiers>) {
  for (const [group, ids] of actual) {
    const expected = wanted.get(group)
    if (expected && ![...ids].some((id) => expected.has(id))) return true
  }
  return false
}
// Weight durations lightly in longer queries. In "which days do we deploy"
// a shared time unit alone is a poor reason to attach another team's notes.
const timeUnits = /^(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)$/
function tokens(value: string, ids = identifiers(value)) {
  const terms = [...ids.values()].flatMap((group) => [...group])
  const text = phrase(value)
    .replace(
      /何时|怎样|怎么|什么|能否|哪些|哪个|哪里|多久|是否|如何|安排|需要|请问|文档|一下|[一两几]个/gu,
      ' ',
    )
    .replace(/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+)/gu, ' $1 ')
  for (const part of text.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []) {
    if (asian.test(part)) {
      const chars = [...part]
      for (let i = 0; i < chars.length - 1; i++) {
        const pair = chars[i] + chars[i + 1]
        if (ignore.has(pair) || /[的了与及把将按为由请至并仅也是或]/u.test(pair)) continue
        // A bigram bridging two ignored words (检查|文件) must not bring
        // unrelated notes into the sharing preview through the fragment 查文.
        if (
          i > 0 &&
          i + 2 < chars.length &&
          ignore.has(chars[i - 1] + chars[i]) &&
          ignore.has(chars[i + 1] + chars[i + 2])
        )
          continue
        terms.push(pair)
      }
    } else if (part.length > 1 && !ignore.has(part) && !/^\d+$/.test(part)) terms.push(part)
  }
  return terms
}
function counts(text: string) {
  const labels = identifiers(text)
  const words = tokens(text, labels)
  const freq = new Map<string, number>()
  for (const word of words) freq.set(word, (freq.get(word) ?? 0) + 1)
  return { freq, length: words.length, labels }
}

// Cache only immutable text analysis. Keep eligibility, alias expansion,
// scoring and selection live, even if a note is edited in place.
const indexed = new WeakMap<ProjectNote, { text: string; data: ReturnType<typeof counts> }>()
function analyse(note: ProjectNote) {
  const cached = indexed.get(note)
  if (cached?.text === note.text) return cached.data
  const data = counts(note.text)
  indexed.set(note, { text: note.text, data })
  return data
}

type Hint = { weight: number; origin?: string; target?: string; label?: string }
type Match = Hint & { word: string }
const groups = (value: string) =>
  normalize(value).match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu) ??
  []
// Use a shared three-character span to join adjacent bigrams. This keeps
// explanations legible without joining terms that were far apart in the goal.
function explain(text: string, matches: Match[], spans: Set<string>) {
  const byWord = new Map(matches.map((m) => [m.word, m]))
  const phrases: Match[] = matches.filter((m) => !asian.test(m.word) || /\d/.test(m.word))
  for (const segment of groups(text)) {
    const chars = [...segment]
    let phrase: Match | undefined
    for (let i = 1; i < chars.length; i++) {
      const pair = chars[i - 1] + chars[i]
      const hit = byWord.get(pair)
      if (!hit) {
        phrase = undefined
        continue
      }
      if (phrase && phrase.origin === hit.origin && spans.has(chars[i - 2] + pair)) {
        phrase.word += chars[i]
        phrase.weight += hit.weight
      } else {
        // If “原始电表” and “电量” match “原始电量”, display “原始 · 电量”
        // instead of a fragment with the same letter on both sides.
        if (phrase && [...phrase.word].length > 2) phrase.word = [...phrase.word].slice(0, -1).join('')
        phrase = { ...hit }
        phrases.push(phrase)
      }
    }
  }
  const ranked = phrases.sort((a, b) => b.weight - a.weight)
  const alias = ranked.find((m) => m.origin)
  const origins = new Set(ranked.flatMap((m) => (m.origin ? [normalize(m.origin)] : [])))
  const relevant = ranked.filter((m) => !origins.has(m.word))
  const top = relevant.length ? relevant : ranked
  const chosen = top.slice(0, 3)
  if (alias && !chosen.includes(alias)) chosen.splice(2, 1, alias)
  return [
    ...new Set(
      chosen.map((m) => {
        const value = m.label ?? m.word
        const term = value.length > 32 ? [...value].slice(0, 30).join('') + '…' : value
        return m.origin ? m.origin + ' → ' + term : term
      }),
    ),
  ].join(' · ')
}
function hints(goal: string, files: string[], notes: ProjectNote[]) {
  const terms = new Map<string, Hint[]>()
  const definitions = new Set<string>()
  const named = new Set<string>()
  const fragments = new Map<string, Set<string>>()
  const inputs = [goal, ...files.map((file) => file.replace(/\.[^./]+$/, ''))].map(phrase)
  const spans = new Set<string>()
  const add = (text: string, weight: number, origin?: string) => {
    for (const segment of groups(text)) {
      const chars = [...segment]
      for (let i = 2; i < chars.length; i++) spans.add(chars[i - 2] + chars[i - 1] + chars[i])
    }
    // The first exact token always outweighs expansion. Keep alternatives
    // when two glossary entries share part of a long name.
    const target = origin ? phrase(text) : undefined
    for (const word of new Set(tokens(text))) {
      const prev = terms.get(word)
      const hint = { weight, origin, target, label: origin ? text : undefined }
      if (!prev) terms.set(word, [hint])
      else if (origin && prev[0].origin) prev.push(hint)
    }
  }
  add(goal, 1)
  for (const file of files) add(file.replace(/\.[^./]+$/, ''), 0.68)
  // Expand a single hop only. Use explicitly defined project equivalents
  // such as "PV = 光伏" or "地源热泵（GSHP）", never free-form instructions.
  const direct = new Set(terms.keys())
  for (const note of notes) {
    if (note.kind !== 'term') continue
    const pair = note.text
      .normalize('NFKC')
      .trim()
      .match(/^([^=()：:\n]{2,36})\s*(?:[=:]\s*([^=():\n]{2,36})|\(([^()=:\n]{2,36})\))[.。]?$/u)
    if (!pair) continue
    const a = pair[1].trim(),
      b = (pair[2] || pair[3]).trim()
    definitions.add(note.id)
    for (const [src, dest] of [
      [a, b],
      [b, a],
    ]) {
      const words = tokens(src)
      const key = phrase(src)
      if (
        words.length &&
        words.every((w) => direct.has(w)) &&
        inputs.some((input) => contains(input, key))
      ) {
        named.add(note.id)
        if (words.length > 1)
          for (const word of words) {
            if (!fragments.has(word)) fragments.set(word, new Set())
            fragments.get(word)!.add(key)
          }
        add(dest, 0.58, src)
      }
    }
  }
  return {
    terms,
    spans,
    definitions,
    named,
    fragments,
    wanted: identifiers([goal, ...files].join(' | ')),
  }
}

// BM25 term-frequency saturation and length normalization. IDF is computed on
// the eligible project corpus only. Dates break ties without using wall time.
export function rankMemory(
  notes: ProjectNote[],
  goal: string,
  files: string[] = [],
  withReasons = true,
) {
  const { terms: query, spans, definitions, named, fragments, wanted } = hints(goal, files, notes)
  if (!query.size) return []
  const rows = notes.map((note) => ({ note, ...analyse(note) }))
  const avg = rows.reduce((s, r) => s + r.length, 0) / rows.length || 1
  const df = new Map<string, number>()
  for (const { freq } of rows)
    for (const word of freq.keys()) if (query.has(word)) df.set(word, (df.get(word) ?? 0) + 1)
  return rows
    .flatMap(({ note, freq, length, labels }) => {
      let score = 0
      let body: string | undefined
      const matches: Match[] = []
      for (const [word, tf] of freq) {
        // "Solar cell" may expand to a full term, never to just "cell".
        const hint = query
          .get(word)
          ?.find((h) => !h.target || contains((body ??= phrase(note.text)), h.target))
        if (!hint) continue
        const idf = Math.log(1 + (rows.length - df.get(word)! + 0.5) / (df.get(word)! + 0.5))
        const strength = query.size > 1 && timeUnits.test(word) ? hint.weight * 0.25 : hint.weight
        const weight = (strength * idf * (tf * 2.2)) / (tf + 1.2 * (0.25 + (0.75 * length) / avg))
        score += weight
        matches.push({ word, weight, origin: hint.origin, label: hint.label })
      }
      if (!score) return []
      const reason = withReasons ? explain(note.text, matches, spans) : ''
      // A direct match to part of an explicitly named compound is weak too.
      // For example, "control panel" shouldn't attach a "control group" note.
      const fragmentOnly = matches.every((m) => {
        const names = fragments.get(m.word)
        return (
          !m.origin &&
          !!names &&
          ![...names].some((name) => contains((body ??= phrase(note.text)), name))
        )
      })
      return [
        {
          note,
          // Definitions often match both sides of an alias. Put relevant
          // working facts ahead of this double match where possible.
          score: definitions.has(note.id) ? score * 0.42 : score,
          reason,
          manualOnly:
            fragmentOnly ||
            (definitions.has(note.id) && !named.has(note.id)) ||
            conflicts(wanted, labels),
          words: matches.map((m) => m.word),
          single: matches.length === 1 && !matches[0].origin && !/\d/.test(matches[0].word),
        },
      ]
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.note.updated - a.note.updated ||
        (a.note.id < b.note.id ? -1 : Number(a.note.id !== b.note.id)),
    )
}

export type MemorySelection = Pick<RequestSpec, 'useMemory' | 'memoryIds' | 'smartMemory'> &
  Partial<Pick<RequestSpec, 'goal' | 'selected'>>

function collectMemory(
  p: Project,
  spec: Pick<MemorySelection, 'goal' | 'selected'>,
  withReasons: boolean,
): Recall[] {
  const eligible = (p.notes ?? []).filter((n) => !n.archived && !n.manual)
  const hits: Recall[] = []
  let length = p.memory.length
  if (p.memory) hits.push({ id: 'brief', reason: '项目背景', selected: true })
  // All current category labels are two characters surrounded by 【】.
  const size = (n: ProjectNote) => n.text.length + 4 + (length ? 1 : 0)
  for (const n of eligible.filter((n) => n.kind === 'rule')) {
    length += size(n)
    hits.push({ id: n.id, reason: '项目约束', selected: true })
  }
  let accepted = 0
  const ranked = rankMemory(
    eligible.filter((n) => n.kind !== 'rule'),
    spec.goal ?? '',
    spec.selected,
    withReasons,
  )
  const strongest = ranked.find((r) => r.note.kind !== 'term' && !r.manualOnly)
  for (const { note, reason, score, manualOnly, single, words } of ranked) {
    if (manualOnly) continue
    // A single weak match, especially if already covered by a stronger
    // multi-term match, stays searchable but is not sent automatically.
    if (single && note.kind !== 'term' && strongest) {
      const shared = strongest.words.length > 1 && strongest.words.includes(words[0])
      if (score < (shared ? 0.65 : 0.4) * strongest.score) continue
    }
    const selected = accepted < maxRecall && length + size(note) <= memoryLimit
    if (selected) {
      accepted++
      length += size(note)
    }
    hits.push({ id: note.id, reason, selected })
  }
  return hits
}

export function recallMemory(p: Project, spec: Pick<MemorySelection, 'goal' | 'selected'>): Recall[] {
  return collectMemory(p, spec, true)
}

// The live counter and consent snapshot require the ordered IDs only.
// Explanations are generated by the same ranker when the picker is opened.
export function recalledIds(p: Project, spec: Pick<MemorySelection, 'goal' | 'selected'>) {
  return collectMemory(p, spec, false)
    .filter((h) => h.selected)
    .map((h) => h.id)
}

export function freezeMemory(p: Project, spec: RequestSpec): RequestSpec {
  if (!spec.useMemory || !spec.smartMemory || spec.memoryIds) return spec
  return { ...spec, memoryIds: recalledIds(p, spec) }
}
