import { DatabaseSync } from 'node:sqlite'
import { live, type BacklogItem, type Run, type Snapshot, type TaskPreview } from '../shared'
import { lastSaved, type StoredRun } from './checkpoint'

// Index only unfinished work. The main window only needs a count on refresh.
// Titles and project references are fetched on demand, never for the widget.
const pending = `(stage='approval' OR (
  stage IN ('interrupted','failed','stopped','shelved')
  AND json_type(data,'$.journal.steps')='array'
  AND json_type(data,'$.authorizedModels')='array'
  AND (stage IN ('interrupted','shelved') OR json_array_length(data,'$.journal.steps')>0)
  AND json_type(data,'$.delivery') IS NULL
))`
const lastActivity =
  "coalesce(json_extract(data,'$.timing.at'),json_extract(data,'$.events[#-1].at'),created)"
export const backlogLimit = 25

// Follow SQLite lower()'s ASCII case folding without changing string offsets.
// Only a bounded, plain-text excerpt crosses the bridge on explicit searches.
function matchExcerpt(goal: string, result: string, keyword: string) {
  const fold = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase())
  const needle = fold(keyword)
  const index = fold(goal).indexOf(needle)
  const inResult = index < 0
  const content = inResult ? result : goal
  const start = inResult ? fold(result).indexOf(needle) : index
  if (start < 0) return
  const end = start + keyword.length
  const before = Array.from(content.slice(Math.max(0, start - 20), start))
  const after = Array.from(content.slice(end, end + 100))
  return {
    inResult,
    before: (before.length > 9 ? '…' : '') + before.slice(-9).join(''),
    text: content.slice(start, end),
    after: after.slice(0, 48).join('') + (after.length > 48 ? '…' : ''),
  }
}

export class Store {
  private db: DatabaseSync
  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA busy_timeout=4000;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS settings (id TEXT PRIMARY KEY, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS vault (id TEXT PRIMARY KEY, data BLOB NOT NULL);
      CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, project TEXT NOT NULL, created INTEGER NOT NULL, stage TEXT NOT NULL, data TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS project_created ON runs(project, created DESC);
      CREATE INDEX IF NOT EXISTS pending_by_activity ON runs(${lastActivity} DESC,id) WHERE ${pending};
    `)
    for (const row of this.db
      .prepare(
        "SELECT data FROM runs WHERE stage NOT IN ('done','rejected','approval','failed','stopped','interrupted','shelved')",
      )
      .all()) {
      const r: Run = JSON.parse(String(row.data))
      if (!live(r.stage)) continue
      r.paused = false
      delete r.shelving
      r.stage = 'interrupted'
      r.ended = lastSaved(r)
      if (r.timing) r.timing.running = false
      r.error = '上次运行中断，未自动重发请求。请核对项目文件与服务商账单。'
      for (const j of r.jobs) if (['queued', 'running'].includes(j.state)) j.state = 'stopped'
      this.saveRun(r)
    }
  }
  atomic<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const v = fn()
      this.db.exec('COMMIT')
      return v
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  get<T>(id: string, empty: T): T {
    const row = this.db.prepare('SELECT data FROM settings WHERE id=?').get(id)
    return row ? JSON.parse(String(row.data)) : empty
  }
  put(id: string, v: unknown) {
    this.db.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').run(id, JSON.stringify(v))
  }
  setKey(id: string, encrypted?: Buffer) {
    if (encrypted) this.db.prepare('INSERT OR REPLACE INTO vault VALUES(?,?)').run(id, encrypted)
    else this.db.prepare('DELETE FROM vault WHERE id=?').run(id)
  }
  key(id: string) {
    const row = this.db.prepare('SELECT data FROM vault WHERE id=?').get(id)
    return row ? Buffer.from(row.data as Uint8Array) : undefined
  }
  keys() {
    return this.db
      .prepare('SELECT id FROM vault')
      .all()
      .map((r) => String(r.id))
  }
  // Reuse copies the opaque encrypted blob. Only the profile IDs leave SQLite.
  // Never compare plaintext keys or return a credential fingerprint to the UI.
  keyGroups(): string[][] {
    return this.db
      .prepare('SELECT json_group_array(id) AS ids FROM vault GROUP BY data HAVING count(*) > 1')
      .all()
      .map((row) => JSON.parse(String(row.ids)))
  }
  saveRun(r: Run) {
    this.db
      .prepare('INSERT OR REPLACE INTO runs VALUES(?,?,?,?,?)')
      .run(r.id, r.projectId, r.created, r.stage, JSON.stringify(r))
  }
  run(id: string): StoredRun | undefined {
    const row = this.db.prepare('SELECT data FROM runs WHERE id=?').get(id)
    return row ? JSON.parse(String(row.data)) : undefined
  }
  backlogCount() {
    return Number(this.db.prepare('SELECT count(*) AS n FROM runs WHERE ' + pending).get()!.n)
  }
  backlog(offset = 0): BacklogItem[] {
    return this.db
      .prepare(
        `SELECT id,project,stage,${lastActivity} AS at,
      substr(json_extract(data,'$.spec.goal'),1,180) AS goal,
      coalesce(json_extract(data,'$.calls'),0) AS calls,
      coalesce(json_array_length(data,'$.journal.steps'),0) AS saved,
      coalesce(json_array_length(data,'$.jobs'),0) AS total,
      (SELECT count(*) FROM json_each(runs.data,'$.jobs') WHERE json_extract(value,'$.state')='done') AS finished
      FROM runs WHERE ${pending}
      ORDER BY ${lastActivity} DESC,id LIMIT ? OFFSET ?`,
      )
      .all(backlogLimit, offset)
      .map((row) => ({
        id: String(row.id),
        projectId: String(row.project),
        stage: row.stage as Run['stage'],
        at: Number(row.at),
        goal: String(row.goal),
        saved: Number(row.saved),
        total: Number(row.total),
        finished: Number(row.finished),
        calls: Number(row.calls),
      }))
  }
  hasPending(id: string) {
    return !!this.db.prepare('SELECT 1 FROM runs WHERE id=? AND ' + pending).get(id)
  }
  // This read-only view can be opened while another run owns the engine.
  // Never return the checkpoint, shared context or proposed file bodies.
  preview(project: string, id: string): TaskPreview | undefined {
    const row = this.db
      .prepare(
        `SELECT id,stage,json_extract(data,'$.spec.goal') AS goal,json_extract(data,'$.result') AS result
       FROM runs WHERE project=? AND id=?`,
      )
      .get(project, id)
    if (!row) return
    return {
      id: String(row.id),
      stage: row.stage as Run['stage'],
      goal: String(row.goal),
      result: String(row.result ?? ''),
    }
  }
  history(project: string, keyword = '', filter = 'all', offset = 0): Snapshot['history'] {
    const fields = keyword
      ? "json_extract(data,'$.spec.goal') goal, json_extract(data,'$.result') result"
      : "substr(json_extract(data,'$.spec.goal'),1,280) goal"
    return this.db
      .prepare(
        `SELECT id,created,stage,${fields},
           coalesce(json_array_length(data,'$.changes'),0) AS files, ${pending} AS pending
         FROM runs
         WHERE project=? AND (?='all' OR stage=? OR (?='failed' AND stage IN ('interrupted','stopped','rejected','shelved'))
           OR (?='pending' AND ${pending}))
         AND (?='' OR instr(lower(json_extract(data,'$.spec.goal')),lower(?))>0
              OR instr(lower(json_extract(data,'$.result')),lower(?))>0)
         ORDER BY created DESC, rowid DESC LIMIT 100 OFFSET ?`,
      )
      .all(project, filter, filter, filter, filter, keyword, keyword, keyword, offset)
      .map((row) => ({
        id: String(row.id),
        created: Number(row.created),
        stage: row.stage as Run['stage'],
        spec: { goal: Array.from(String(row.goal)).slice(0, 280).join('') },
        ...(keyword ? { match: matchExcerpt(String(row.goal), String(row.result ?? ''), keyword) } : {}),
        files: Number(row.files),
        pending: !!row.pending,
      }))
  }
  removeRun(id: string) {
    this.db.prepare('DELETE FROM runs WHERE id=?').run(id)
  }
  close() {
    this.db.close()
  }
}
