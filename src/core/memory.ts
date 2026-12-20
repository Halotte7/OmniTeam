import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { notesFor, type Project, type ProjectNote, type Run } from '../shared'
import { checkText } from './files'
import { memoryLimit, type MemorySelection } from './retrieval'

const id = z.string().uuid()
const fields = {
  kind: z.enum(['fact', 'decision', 'rule', 'term']),
  manual: z.boolean().optional(),
  text: z.string().trim().min(1).max(2000),
}
const change = z
  .object({
    project: id,
    version: z.number().int().nonnegative(),
    edit: z.discriminatedUnion('action', [
      z.object({ action: z.literal('brief'), text: z.string().max(5000) }).strict(),
      z.object({ action: z.literal('create'), ...fields, source: id.optional() }).strict(),
      z.object({ action: z.literal('update'), id, ...fields }).strict(),
      z.object({ action: z.literal('archive'), id, archived: z.boolean() }).strict(),
      z.object({ action: z.literal('delete'), id }).strict(),
    ]),
  })
  .strict()

// UI metadata, links to runs and archived notes never enter the prompt.
export function selectedMemory(p: Project, spec: MemorySelection) {
  if (!spec.useMemory) return ''
  const entries = notesFor(p, spec)
  if (spec.memoryIds && entries.length !== spec.memoryIds.length)
    throw Error('记忆条目已更改或归档，请重新选择本轮记忆')
  const content = entries
    .map((n) => (n.id === 'brief' ? n.text : '【' + n.title + '】' + n.text))
    .join('\n')
  if (content.length > memoryLimit) throw Error('共享记忆超过 10000 字，请减少本轮选中条目')
  return checkText(content)
}

export function editMemory(
  p: Project,
  request: unknown,
  find: (id: string) => Run | undefined,
): Project {
  const { project, edit, version } = change.parse(request)
  if (project !== p.id || version !== (p.memoryVersion ?? 0))
    throw Error('项目或记忆版本已变化，请核对后再保存')
  const next = { ...p, memoryVersion: version + 1 }
  const notes = p.notes?.slice() ?? []
  if ('text' in edit) {
    checkText(edit.text)
    if (
      edit.text.trim() &&
      (notes.some((n) => n.id !== ('id' in edit ? edit.id : '') && n.text === edit.text.trim()) ||
        (edit.action !== 'brief' && p.memory.trim() === edit.text))
    )
      throw Error('项目已有相同记忆，请检查已归档的条目')
  }
  if (edit.action === 'brief') return { ...next, memory: edit.text }
  const updated = Date.now()
  if (edit.action === 'create') {
    if (notes.length >= 60) throw Error('每个项目最多 60 条记忆，请整理后再添加')
    if (edit.source) {
      const run = find(edit.source)
      if (
        !run ||
        run.projectId !== p.id ||
        run.stage !== 'done' ||
        !run.memory?.trim() ||
        run.memory.trim() !== edit.text
      )
        throw Error('仅可采纳本项目已完成任务的原始建议')
      if (notes.some((n) => n.source === edit.source)) throw Error('已采纳这条建议')
    }
    const note: ProjectNote = {
      id: randomUUID(),
      text: edit.text,
      kind: edit.kind,
      updated,
      archived: false,
      manual: edit.manual,
      source: edit.source,
    }
    notes.unshift(note)
  } else {
    const i = notes.findIndex((n) => n.id === edit.id)
    if (i < 0) throw Error('记忆条目不存在')
    const note = notes[i]
    if (edit.action === 'delete') {
      if (!note.archived) throw Error('请先归档记忆')
      notes.splice(i, 1)
    } else if (edit.action === 'archive') notes[i] = { ...note, archived: edit.archived, updated }
    else
      notes[i] = {
        ...note,
        kind: edit.kind,
        text: edit.text,
        updated,
        manual: edit.manual ?? note.manual,
        revised: note.revised || note.text !== edit.text,
      }
  }
  return { ...next, notes }
}
