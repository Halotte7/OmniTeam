import {
  lstatSync,
  realpathSync,
  readFileSync,
  openSync,
  closeSync,
  readdirSync,
  writeFileSync,
  mkdirSync,
  linkSync,
  unlinkSync,
  renameSync,
} from 'node:fs'
import { join, resolve, relative, sep, dirname, parse, extname } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Change, DiskCheck, DiskState, FileEdit } from '../shared'

const types = new Set(
  'txt md mdx rst csv tsv json jsonc yaml yml xml toml ts tsx js cjs mjs jsx css scss less html htm vue svelte py rs go java c cpp h hpp cs rb php sql lua r swift kt dart sh ps1 bat cmd ini conf graphql tex'.split(
    ' ',
  ),
)
const ignored =
  /^(node_modules|dist|coverage|target|build|vendor|__pycache__|out|release|secrets?|credentials?|id_rsa|private|windows|system32)$/i
const secretName =
  /(^|[-_. ])(passwords?|credentials?|secrets?|private[ _-]?key|api[ _-]?keys?|tokens?|auth|cookies?)([-_. ]|$)/i
const winDevice = /^(con|nul|prn|aux|com[0-9¹²³]|lpt[0-9¹²³])(\.|$)/i
export function checkPath(path: string, folder = false) {
  if (!path || path.length > 220 || path.normalize() !== path || path.split('/').length > 12)
    throw Error('路径长度或格式不允许')
  for (const part of path.split('/')) {
    if (
      !part ||
      part.startsWith('.') ||
      part.startsWith(' ') ||
      /[. ]$/.test(part) ||
      /[\x00-\x1f\x7f<>:"\\|?*~\u202a-\u202e\u2066-\u2069]/.test(part) ||
      winDevice.test(part) ||
      ignored.test(part) ||
      secretName.test(part)
    )
      throw Error('受保护的路径或文件名')
  }
  if (!folder && !types.has(extname(path).slice(1).toLowerCase())) throw Error('仅允许支持的文本文件')
  return path
}
export function checkText(text: string) {
  if (
    text.includes('\0') ||
    text.includes('\ufffd') ||
    Buffer.byteLength(text) > 80000 ||
    !text.isWellFormed()
  )
    throw Error('仅支持 80 KB 以内的有效 UTF-8 文本')
  if (
    /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk-[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9_]{25,}|AKIA[A-Z0-9]{16})\b|(?:api[_-]?key|password|access[_-]?token)\s*[:=]\s*["']?[a-zA-Z0-9_+/.=-]{12,}/i.test(
      text,
    )
  )
    throw Error('可能包含敏感内容，已阻止')
  return text
}
const info = (p: string) => lstatSync(p, { throwIfNoEntry: false })
export function rootPath(path: string) {
  const root = realpathSync.native(path)
  if (root === parse(root).root || !info(root)?.isDirectory() || root.startsWith('\\\\'))
    throw Error('请选择本地项目子目录')
  return root
}
function exactRoot(root: string) {
  if (rootPath(root) !== root) throw Error('项目根目录发生变化')
}
function resolveSafe(root: string, path: string, create = false) {
  exactRoot(root)
  checkPath(path)
  let current = root
  for (const part of path.split('/').slice(0, -1)) {
    current = join(current, part)
    if (!info(current) && create) mkdirSync(current)
    const s = info(current)
    if (s && (!s.isDirectory() || s.isSymbolicLink() || realpathSync.native(current) !== current))
      throw Error('禁止链接、目录别名或非目录路径')
  }
  const dest = resolve(root, path)
  if (relative(root, dest).split(sep).join('/') !== path) throw Error('路径越界')
  const s = info(dest)
  if (s && (!s.isFile() || s.isSymbolicLink() || s.nlink !== 1 || realpathSync.native(dest) !== dest))
    throw Error('禁止链接、别名或特殊文件')
  return dest
}
export function read(root: string, path: string) {
  const dest = resolveSafe(root, path)
  const s = info(dest)
  if (!s) return null
  if (s.size > 80000) throw Error('文件过大')
  return checkText(readFileSync(dest, 'utf8'))
}
function hasExpectedBase(root: string, path: string, before: string | null) {
  // For a new file we never need the contents of an existing, unselected file.
  return before === null ? !info(resolveSafe(root, path)) : read(root, path) === before
}
/** One local observation. Never return new file bodies or absolute paths. */
export function checkDisk(root: string, changes: Change[], stage: 'approval' | 'done'): DiskCheck {
  const files = changes.map(({ path, before, content }) => {
    let state: DiskState
    try {
      if (stage === 'approval' && before === null) {
        state = hasExpectedBase(root, path, null) ? 'ready' : 'occupied'
      } else {
        const current = read(root, path)
        if (current === null) state = 'missing'
        else if (stage === 'approval') state = current === before ? 'ready' : 'changed'
        else state = current === content ? 'verified' : 'changed'
      }
    } catch {
      state = 'blocked'
    }
    return { path, state }
  })
  return { at: Date.now(), files }
}
export function inventory(root: string) {
  exactRoot(root)
  const files: string[] = []
  let left = 4000
  function walk(dir: string, depth: number) {
    if (depth > 10) return
    let entries
    try {
      entries = readdirSync(join(root, dir), { withFileTypes: true })
    } catch {
      return
    }
    for (const item of entries) {
      if (files.length >= 500 || --left <= 0) return
      if (item.isSymbolicLink()) continue
      const path = dir + item.name
      try {
        checkPath(path, item.isDirectory())
        if (item.isDirectory()) {
          if (realpathSync.native(join(root, path)) === join(root, path)) walk(path + '/', depth + 1)
        } else if (item.isFile() && info(join(root, path))!.size <= 80000) files.push(path)
      } catch {
        continue
      }
    }
  }
  walk('', 0)
  return { files: files.sort(), truncated: left <= 0 || files.length >= 500 }
}
export function snapshot(root: string, selected: string[]) {
  const files = new Map<string, string>()
  let len = 0
  for (const path of selected) {
    const text = read(root, path)
    if (text === null) throw Error('文件已不存在，请刷新项目')
    if ((len += text.length) > 26000) throw Error('所选内容超过 26,000 字符，请分批处理')
    files.set(path, text)
  }
  return files
}
export function proposals(
  root: string,
  folder: string,
  source: Map<string, string>,
  files: FileEdit[],
  author: string,
) {
  if (folder) checkPath(folder, true)
  const names = new Set<string>()
  return files
    .map(({ path, content }) => {
      checkPath(path)
      checkText(content)
      if (folder && !path.startsWith(folder + '/'))
        throw Error('超出写入范围，请将文件放入 ' + folder + '/')
      if (names.has(path.toLowerCase())) throw Error('同一提案出现重名文件')
      names.add(path.toLowerCase())
      const before = source.get(path) ?? null
      if (!hasExpectedBase(root, path, before)) throw Error('文件未获授权或已被外部修改：' + path)
      return { path, before, content, author }
    })
    .filter((c) => c.before !== c.content)
}
export function safeAuto(changes: Change[]) {
  const special =
    /(^|\/)(agents?|claude|gemini|copilot-instructions|instructions|system|memory|skills?|rules?|cmakelists|requirements[\w.-]*|constraints[\w.-]*|pip[\w.-]*|robots|security|manifest)\.(md|txt)$/i
  return changes.every(
    (c) =>
      c.before === null &&
      /\.(txt|md)$/i.test(c.path) &&
      !special.test(c.path) &&
      !/[<>]|\]\(|!\[|https?:|data:|^---\s*$|^:::+|\{\{|^\s*(?:#\!|\[.+\]:)|[\u202a-\u202e\u2066-\u2069]/im.test(
        c.content,
      ),
  )
}
export function applyChanges(root: string, changes: Change[]) {
  const staged: { dest: string; tmp: string; change: Change }[] = []
  const done: typeof staged = []
  const seen = new Set()
  for (const c of changes) {
    checkText(c.content)
    if (seen.has(c.path.toLowerCase()) || !hasExpectedBase(root, c.path, c.before))
      throw Error('检测到文件冲突，已阻止写入：' + c.path)
    seen.add(c.path.toLowerCase())
  }
  try {
    for (const change of changes) {
      const dest = resolveSafe(root, change.path, true)
      const tmp = join(dirname(dest), '.omni-' + randomUUID() + '.tmp')
      const fd = openSync(tmp, 'wx', 0o600)
      staged.push({ dest, tmp, change })
      try {
        writeFileSync(fd, change.content)
      } finally {
        closeSync(fd)
      }
    }
    for (const s of staged) {
      if (!hasExpectedBase(root, s.change.path, s.change.before)) throw Error('文件写入前发生冲突')
      if (s.change.before === null) {
        linkSync(s.tmp, s.dest)
      } else renameSync(s.tmp, s.dest)
      done.push(s)
      // Once linked, the target is visible even if removing its staging name fails.
      if (s.change.before === null) unlinkSync(s.tmp)
    }
    const check = checkDisk(root, changes, 'done')
    if (check.files.some((f) => f.state !== 'verified')) throw Error('文件写入后未能核对全部内容')
    return check.at
  } catch (e) {
    let incomplete = false
    for (const { change, dest, tmp } of done.reverse()) {
      try {
        if (change.before === null && info(tmp)) unlinkSync(tmp)
        if (read(root, change.path) !== change.content) {
          incomplete = true
          continue
        }
        if (change.before === null) unlinkSync(dest)
        else writeFileSync(dest, change.before)
      } catch {
        incomplete = true
      }
    }
    if (incomplete) throw Error('回滚未完全成功，请对照审批差异和项目历史检查文件')
    throw e
  } finally {
    for (const { tmp } of staged)
      try {
        if (info(tmp)) unlinkSync(tmp)
      } catch {}
  }
}
