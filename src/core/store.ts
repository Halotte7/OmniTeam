import { DatabaseSync } from 'node:sqlite'
import { live, type Run, type Snapshot } from '../shared'
import type { StoredRun } from './checkpoint'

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
    `)
    for (const row of this.db
      .prepare(
        "SELECT data FROM runs WHERE stage NOT IN ('done','rejected','approval','failed','stopped','interrupted')",
      )
      .all()) {
      const r: Run = JSON.parse(String(row.data))
      if (!live(r.stage)) continue
      r.paused = false
      r.stage = 'interrupted'
      r.ended = Date.now()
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
  saveRun(r: Run) {
    this.db
      .prepare('INSERT OR REPLACE INTO runs VALUES(?,?,?,?,?)')
      .run(r.id, r.projectId, r.created, r.stage, JSON.stringify(r))
  }
  run(id: string): StoredRun | undefined {
    const row = this.db.prepare('SELECT data FROM runs WHERE id=?').get(id)
    return row ? JSON.parse(String(row.data)) : undefined
  }
  history(project: string, keyword = '', filter = 'all'): Snapshot['history'] {
    return this.db
      .prepare(
        `SELECT id,created,stage,substr(json_extract(data,'$.spec.goal'),1,280) goal FROM runs
         WHERE project=? AND (?='all' OR stage=? OR (?='failed' AND stage IN ('interrupted','stopped','rejected')))
         AND (?='' OR instr(lower(json_extract(data,'$.spec.goal')),lower(?))>0
              OR instr(lower(json_extract(data,'$.result')),lower(?))>0)
         ORDER BY created DESC, rowid DESC LIMIT 100`,
      )
      .all(project, filter, filter, filter, keyword, keyword, keyword)
      .map((row) => ({
        id: String(row.id),
        created: Number(row.created),
        stage: row.stage as Run['stage'],
        spec: { goal: String(row.goal) },
      }))
  }
  removeRun(id: string) {
    this.db.prepare('DELETE FROM runs WHERE id=?').run(id)
  }
  close() {
    this.db.close()
  }
}
