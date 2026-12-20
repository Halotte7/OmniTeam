import {
  mkdtempSync,
  lstatSync,
  realpathSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  rmSync,
} from 'node:fs'
import { join, dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { binary, command, environment } from '../providers/cli'
import { checkPath, checkText } from './files'
import type { FileEdit } from '../shared'

// Never stage in a user's index. Only consented UTF-8 files reach this shadow repository.
export class Workspace {
  readonly root: string
  private gitExe?: string
  private repo: string
  private env: NodeJS.ProcessEnv
  private queue: Promise<unknown> = Promise.resolve()
  private constructor(
    base: string,
    runId: string,
    useGit: boolean,
    private signal: AbortSignal,
    fresh: boolean,
  ) {
    if (!/^[a-z0-9-]+$/.test(runId)) throw Error('无效任务 ID')
    const folder = join(base, runId)
    mkdirSync(folder, { recursive: true })
    if (lstatSync(folder).isSymbolicLink() || realpathSync.native(folder) !== folder)
      throw Error('私有工作区路径已变化')
    // On Windows, Git can reject the worktree metadata path even with
    // core.longpaths enabled. Keep temporary path components short.
    this.root = fresh ? mkdtempSync(join(folder, 'resume-')) : folder
    this.repo = join(this.root, 'snapshot')
    mkdirSync(this.repo)
    this.env = {
      ...environment(),
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
      GIT_TERMINAL_PROMPT: '0',
      GIT_AUTHOR_NAME: 'OmniTeam',
      GIT_COMMITTER_NAME: 'OmniTeam',
      GIT_AUTHOR_EMAIL: 'omniteam@localhost',
      GIT_COMMITTER_EMAIL: 'omniteam@localhost',
    }
    if (useGit && !(process.platform === 'win32' && this.repo.length > 174))
      try {
        this.gitExe = binary('git')
      } catch {}
  }
  static async create(
    base: string,
    runId: string,
    files: Map<string, string>,
    useGit = true,
    signal = new AbortController().signal,
    fresh = false,
  ) {
    signal.throwIfAborted()
    const workspace = new Workspace(base, runId, useGit, signal, fresh)
    if (workspace.gitExe) await workspace.git(workspace.repo, 'init', '-q', '-b', 'main')
    workspace.write(
      workspace.repo,
      Array.from(files, ([path, content]) => ({ path, content })),
    )
    if (workspace.gitExe) await workspace.commit(workspace.repo, 'Authorized input')
    return workspace
  }
  get versioned() {
    return !!this.gitExe
  }
  private async git(cwd: string, ...args: string[]) {
    this.signal.throwIfAborted()
    const result = await command(
      this.gitExe!,
      [
        '-c',
        'core.hooksPath=' + join(this.root, 'no-hooks'),
        '-c',
        'core.autocrlf=false',
        '-c',
        'core.longpaths=true',
        '-c',
        'commit.gpgSign=false',
        ...args,
      ],
      cwd,
      this.env,
      AbortSignal.any([this.signal, AbortSignal.timeout(10000)]),
    )
    if (result.code !== 0) throw Error('私有 Git 快照操作失败，请检查 Git 版本、磁盘空间与目录权限')
    return result.stdout.trim()
  }
  private write(dir: string, files: FileEdit[]) {
    for (const f of files) {
      const target = join(dir, checkPath(f.path))
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, checkText(f.content))
    }
  }
  private async commit(dir: string, title: string) {
    await this.git(dir, 'add', '-A')
    await this.git(dir, 'commit', '--allow-empty', '-qm', title)
    return this.git(dir, 'rev-parse', 'HEAD')
  }
  draft(files: FileEdit[]) {
    // Serialize repository metadata changes while leaving model calls and the control pipe responsive.
    const task = this.queue.then(() => this.persistDraft(files))
    this.queue = task
    return task
  }
  private async persistDraft(files: FileEdit[]) {
    this.signal.throwIfAborted()
    const id = 'draft-' + randomUUID().replaceAll('-', '').slice(0, 16),
      dir = mkdtempSync(join(this.root, 'd-'))
    if (!this.gitExe) {
      this.write(dir, files)
      return
    }
    await this.git(this.repo, 'worktree', 'add', '--quiet', '-b', id, dir, 'HEAD')
    try {
      this.write(dir, files)
      return await this.commit(dir, 'Independent proposal')
    } finally {
      if (!this.signal.aborted) await this.git(this.repo, 'worktree', 'remove', '--force', dir)
    }
  }
  async finish(files: FileEdit[]) {
    await this.queue
    this.signal.throwIfAborted()
    this.write(this.repo, files)
    if (this.gitExe) return this.commit(this.repo, 'Reviewed proposal')
  }
  static discard(base: string, runId: string) {
    if (!/^[0-9a-f-]{36}$/.test(runId)) throw Error('无效任务 ID')
    const path = join(base, runId)
    if (existsSync(path)) rmSync(path, { recursive: true, force: true })
  }
}
