import { createHash } from 'node:crypto'
import { callLog } from './router'
import {
  callLimit,
  type Activity,
  type FileEdit,
  type Profile,
  type Project,
  type Recovery,
  type Run,
} from '../shared'

// Persist only validated data alongside its receipt. Never persist raw output,
// a prompt, account material, a working directory handle or a CLI session.
type Step = {
  key: string
  action: Activity
  job?: string
  sequence: number
  path?: string
  data: unknown
}
export type StoredRun = Run & {
  journal?: { scope: string; steps: Step[] }
}

export function fingerprint(value: unknown) {
  return createHash('sha256')
    .update(
      JSON.stringify(value, (_key, item) =>
        item && typeof item === 'object' && !Array.isArray(item)
          ? Object.fromEntries(
              Object.keys(item)
                .sort()
                .map((key) => [key, item[key]]),
            )
          : item,
      ),
    )
    .digest('hex')
}

export function scope(
  run: Run,
  project: Project,
  input: string,
  profiles: Profile[],
  keys?: Record<string, string>,
) {
  return fingerprint({
    version: 1,
    project: project.id,
    root: project.root,
    input,
    spec: run.spec,
    roles: run.roles,
    profiles,
    generations: profiles.map((p) => keys?.[p.id] ?? ''),
    reviewer: run.reviewerFamily,
  })
}

// Engine parsing adds "before" and author data on some steps. Only the validated
// wire fields are needed to parse and enforce current file rules again.
export function cleanStep(result: unknown) {
  if (!result || typeof result !== 'object' || !('files' in result)) return result
  const { changes: _, files, ...rest } = result as { changes?: unknown; files: FileEdit[] }
  return { ...rest, files: files.map(({ path, content }) => ({ path, content })) }
}

export function savedFiles(r: StoredRun) {
  return (r.journal?.steps ?? []).flatMap(({ data, sequence }) => {
    const files = (data as { files?: FileEdit[] }).files
    return (files || []).map(({ path, content }) => ({ path, content, sequence }))
  })
}

export function recovery(r: StoredRun): Recovery | undefined {
  if (!r.journal?.steps.length || r.delivery || !['interrupted', 'failed', 'stopped'].includes(r.stage))
    return
  const remaining = callLimit(r) - r.calls
  const uncertain =
    r.reserved > 1e-8 ||
    callLog(r).some(
      (c) => c.billing === 'api' && c.charge?.actualUsd == null && c.charge?.estimate == null,
    )
  const reviewed = r.journal.steps.some(
    (s) => s.action === 'review' && (s.data as { approved: boolean }).approved,
  )
  const extendBy = !uncertain && remaining === 0 && !reviewed && r.calls < 40 ? 40 - r.calls : undefined
  const reason = uncertain
    ? '有付费调用缺少用量或费用凭据，无法安全续跑。请先核对账单。'
    : remaining <= 0 && !reviewed && !extendBy
      ? '已达到任务调用上限。'
      : undefined
  return {
    extendBy,
    saved: r.journal.steps.length,
    remaining,
    finishedJobs: r.jobs.filter((j) => j.state === 'done').length,
    reason,
  }
}

export function restart(saved: StoredRun, expected: string, additional?: number): StoredRun {
  const info = recovery(saved)
  if (!info || !saved.journal) throw Error('没有可恢复的进度')
  if (info.reason) throw Error(info.reason)
  if (info.extendBy && additional == null) throw Error('已达到原任务调用上限，请明确选择追加次数')
  if (
    additional != null &&
    (!info.extendBy || !Number.isInteger(additional) || additional < 1 || additional > info.extendBy)
  )
    throw Error('无法按此次数追加授权，单轮调用上限为 40 次')
  if (saved.journal.scope !== expected)
    throw Error('文件、记忆、角色或模型授权已变化。请恢复原设置或复用任务。')
  const r = structuredClone(saved)
  if (additional) r.additionalCalls = (r.additionalCalls ?? 0) + additional
  for (const call of callLog(r)) if (!call.charge && call.route) call.route.lost = true
  for (const job of r.jobs)
    if (job.state !== 'done') {
      job.state = 'queued'
      delete job.ended
      delete job.started
    }
  delete r.ended
  delete r.error
  delete r.recovery
  delete r.revision
  delete r.commit
  delete r.memory
  r.restarts = (r.restarts ?? 0) + 1
  r.changes = []
  r.result = ''
  r.stage = r.jobs.length ? 'working' : 'planning'
  r.paused = false
  return r
}

// Final output, editable drafts and the private journal have different scopes.
// Never send a journal to a renderer, including the main window.
export function publicRun(r: StoredRun) {
  const { journal: _, ...visible } = r
  return { ...visible, recovery: recovery(r) }
}
