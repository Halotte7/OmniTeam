import type { RequestSpec } from '../shared'

export type Draft = { spec: RequestSpec; models?: string[] }

// The desktop window owns this shelf. No storage, renderer bridge or browser history.
// Re-opening a draft never reuses paid, autonomous or CLI consent.
function safe(draft?: Draft): Draft | undefined {
  if (!draft) return
  const { spec, models } = draft
  if (!spec.goal && !spec.reference && !spec.selected.length) return
  return { spec: { ...spec, budget: 0, mode: 'guided' }, models: models?.slice() }
}
export class Drafts {
  private current = new Map<string, Draft>()
  private previous = new Map<string, Draft>()

  read(project: string) {
    return { draft: this.current.get(project), previous: this.previous.get(project) }
  }

  save(project: string, draft: Draft) {
    const copy = safe(draft)
    if (copy) this.current.set(project, copy)
    else this.current.delete(project)
  }

  begin(project: string, seed?: Draft) {
    const old = this.current.get(project)
    if (old) this.previous.set(project, old)
    this.current.delete(project)
    if (seed) this.save(project, seed)
  }

  restore(project: string) {
    const draft = this.previous.get(project)
    if (draft) {
      this.previous.delete(project)
      this.current.set(project, draft)
    }
    return draft
  }

  sent(project: string) {
    this.current.delete(project)
    this.restore(project)
  }

  forgetSource(project: string, runId: string) {
    for (const shelf of [this.current, this.previous]) {
      const draft = shelf.get(project)
      if (draft?.spec.reference?.runId !== runId) continue
      const copy = safe({ ...draft, spec: { ...draft.spec, reference: undefined } })
      if (copy) shelf.set(project, copy)
      else shelf.delete(project)
    }
  }
}
