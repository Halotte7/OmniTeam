import { spawn, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  realpathSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, delimiter, isAbsolute, basename, dirname, extname } from 'node:path'
import {
  services,
  codexReady,
  codexNotFound,
  codexRestricted,
  claudeReady,
  type Profile,
  type Receipt,
} from '../shared'
import { classifyCodexLogin, codexEnvironment, CodexSetupError, deniedAtStartup } from './codex'
import { numeric } from './http'
import { reservation } from '../core/router'

const win = process.platform === 'win32'
export function codexBins(prefix: string, arch: string = process.arch) {
  if (arch !== 'x64' && arch !== 'arm64') return []
  const target = (arch === 'arm64' ? 'aarch64' : 'x86_64') + '-pc-windows-msvc'
  const modules = join(prefix, 'node_modules', '@openai')
  const cli = join(modules, 'codex')
  const pkg = 'codex-win32-' + arch
  // npm shims are scripts. Resolve the native program shipped by the official package instead.
  return [join(cli, 'node_modules', '@openai', pkg), join(modules, pkg), cli].flatMap((root) =>
    ['bin', 'codex'].map((bin) => join(root, 'vendor', target, bin, 'codex.exe')),
  )
}
export function binary(name: string, override = '') {
  if (!/^(codex|claude|kimi|zcode|git)$/.test(name)) throw Error('未知程序')
  const names = win ? [...(name === 'zcode' ? ['zcode-windows-x64.exe'] : []), name + '.exe'] : [name]
  const dirs = (process.env.PATH ?? '').split(delimiter).filter(isAbsolute)
  const candidates = override ? [override] : dirs.flatMap((dir) => names.map((n) => join(dir, n)))
  if (!override && win && name === 'codex') {
    for (const dir of dirs) if (existsSync(join(dir, 'codex.cmd'))) candidates.push(...codexBins(dir))
    // Explorer can retain an older PATH after the official installer completes.
    const { USERPROFILE, APPDATA } = process.env
    if (USERPROFILE && isAbsolute(USERPROFILE))
      candidates.push(
        join(USERPROFILE, '.local', 'bin', 'codex.exe'),
        join(USERPROFILE, '.codex', 'bin', 'codex.exe'),
      )
    if (APPDATA && isAbsolute(APPDATA)) candidates.push(...codexBins(join(APPDATA, 'npm')))
  }
  let zcodeDesktop = false
  for (const path of candidates) {
    if (
      !isAbsolute(path) ||
      !names.includes(basename(path).toLowerCase()) ||
      !existsSync(path) ||
      !statSync(path).isFile()
    )
      continue
    const resolved = realpathSync(path)
    if (win && extname(resolved).toLowerCase() !== '.exe') continue
    if (
      win &&
      name === 'zcode' &&
      basename(resolved).toLowerCase() === 'zcode.exe' &&
      existsSync(join(dirname(resolved), 'resources', 'glm', 'zcode.cjs'))
    ) {
      zcodeDesktop = true
      continue
    }
    return resolved
  }
  if (zcodeDesktop) throw Error('请选择独立的 ZCode CLI，桌面版 ZCode.exe 无法直接执行任务')
  if (name === 'codex') throw new CodexSetupError(codexNotFound)
  throw Error('找不到 ' + name + ' 可执行文件，请安装官方 CLI 并配置 PATH 或选择程序')
}
export function environment(proxy?: string) {
  const env: NodeJS.ProcessEnv = {}
  for (const name of [
    'PATH',
    'PATHEXT',
    'SystemRoot',
    'WINDIR',
    'ComSpec',
    'USERPROFILE',
    'USERNAME',
    'HOME',
    'APPDATA',
    'LOCALAPPDATA',
    'TEMP',
    'TMP',
    'TMPDIR',
    'LANG',
    'LC_ALL',
    'HTTP_PROXY',
    'HTTPS_PROXY',
    'NO_PROXY',
    'CODEX_HOME',
    'KIMI_CODE_HOME',
  ]) {
    if (process.env[name]) env[name] = process.env[name]
  }
  if (proxy && !env.HTTPS_PROXY) env.HTTPS_PROXY = proxy
  return env
}

export function stopChild(child: import('node:child_process').ChildProcess) {
  let killed = false
  return () => {
    if (!child.pid || killed || child.exitCode != null || child.signalCode != null) return
    killed = true
    if (win)
      spawnSync(
        join(process.env.SystemRoot!, 'System32', 'taskkill.exe'),
        ['/PID', String(child.pid), '/T', '/F'],
        { windowsHide: true, stdio: 'ignore', timeout: 2500 },
      )
    else
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {}
    child.kill('SIGKILL')
  }
}

export function command(
  exe: string,
  args: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
  input = '',
) {
  signal.throwIfAborted()
  return new Promise<{ stdout: string; stderr: string; code: number | null }>((resolve, reject) => {
    const child = spawn(exe, args, {
      cwd,
      env,
      shell: false,
      windowsHide: true,
      detached: !win,
      stdio: 'pipe',
    })
    const out: Buffer[] = [],
      err: Buffer[] = []
    let length = 0,
      overflow = false
    const kill = stopChild(child)
    const collect = (chunks: Buffer[]) => (b: Buffer) => {
      length += b.length
      if (length > 3_000_000) {
        overflow = true
        kill()
        return
      }
      chunks.push(b)
    }
    child.stdout.on('data', collect(out))
    child.stderr.on('data', collect(err))
    child.stdin.on('error', () => {})
    child.on('error', () => reject(Error('无法启动 ' + basename(exe))))
    signal.addEventListener('abort', kill, { once: true })
    child.on('close', (code) => {
      signal.removeEventListener('abort', kill)
      if (signal.aborted) return reject(signal.reason)
      if (overflow) return reject(Error('CLI 输出过大'))
      resolve({ stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString(), code })
    })
    child.stdin.end(input)
  })
}
export async function codexStatus(
  exe = binary('codex'),
  signal = AbortSignal.timeout(12000),
  env = environment(),
) {
  return classifyCodexLogin(await command(exe, ['login', 'status'], tmpdir(), env, signal))
}
const claudeSafe = ['--safe-mode', '--restricted']
export function claudePlanStatus(raw: string) {
  let info
  try {
    info = JSON.parse(raw)
  } catch {
    return '无法验证 Claude 订阅，请更新官方 CLI'
  }
  if (info?.loggedIn !== true) return '请运行 claude auth login 登录 Claude 订阅'
  if (info.authMethod !== 'claude.ai' || info.apiProvider !== 'firstParty' || info.apiKeySource)
    return '不是 Claude 订阅认证，已停用此通道'
  if (
    !['pro', 'max', 'team', 'enterprise', 'ultra'].includes(String(info.subscriptionType).toLowerCase())
  )
    return '未确认 Claude 套餐，已暂停调用'
  return claudeReady
}
async function checkClaude(exe: string, signal = AbortSignal.timeout(12000)) {
  const r = await command(exe, [...claudeSafe, 'auth', 'status'], tmpdir(), environment(), signal)
  if (r.code !== 0) return '请在官方 Claude Code 中登录订阅并检查版本'
  return claudePlanStatus(r.stdout)
}
export async function detect(p: Profile, dataRoot?: string) {
  const fmt = services[p.provider][2]
  const exe = binary(fmt, p.binary)
  if (fmt === 'codex') return codexStatus(exe, undefined, codexEnvironment(p, environment(), dataRoot))
  if (p.provider === 'claudePlan') return checkClaude(exe)
  const r = await command(exe, ['--version'], tmpdir(), environment(), AbortSignal.timeout(10000))
  if (r.code !== 0) throw Error('无法获取版本')
  if (fmt === 'zcode') {
    const help = await command(exe, ['--help'], tmpdir(), environment(), AbortSignal.timeout(10000))
    if (
      help.code !== 0 ||
      !['--prompt', '--mode', '--disallowed-tools', '--workflow-mode', '--json'].every((arg) =>
        help.stdout.includes(arg),
      )
    )
      throw Error('请检查独立 ZCode CLI 是否支持工具限制与 JSON 输出')
  }
  return (
    '已安装 ' +
    (r.stdout.match(/\d+\.\d+\.\d+/)?.[0] ?? '') +
    ' · ' +
    (fmt === 'claude' ? '需独立 API Key' : '登录及额度未知')
  )
}
const blockedTools = [
  'Read Write Edit MultiEdit Bash Shell Glob Grep WebFetch WebSearch NotebookEdit Skill',
  'Agent Task AskUserQuestion EnterPlanMode ExitPlanMode SendMessage TaskOutput TaskStop',
  'TodoRead TodoWrite ListSessions ReadSession CreateSession ForkSession SendToSession',
  'WaitSessions InterruptSession RenameSession ListModels',
].join(' ')

// Only use this in the fresh, disposable task directory. Keep the official provider
// configuration in place while confining session data and disabling project extensions.
export function prepareZcode(dir: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const runtime = join(dir, 'runtime')
  mkdirSync(runtime, { mode: 0o700 })
  const config = {
    features: { mcp: false, subagent: false, memory: false, skill: false },
    memory: { use: false },
    plugins: { enabled: false },
    skills: { enabled: false },
    hooks: { enabled: false },
  }
  writeFileSync(join(dir, '.env'), '', { flag: 'wx' })
  writeFileSync(join(dir, 'zcode.json'), JSON.stringify(config), { flag: 'wx' })
  return {
    ...env,
    ZCODE_STORAGE_DIR: runtime,
    ZCODE_SESSION_DB_PATH: join(runtime, 'sessions.db'),
    ZCODE_LOG_DIR: join(runtime, 'logs'),
  }
}

export function invocation(p: Profile, prompt: string, dir: string, kimiStdin = false) {
  const fmt = services[p.provider][2]
  const m = p.model ? ['--model', p.model] : []
  if (fmt === 'codex')
    return {
      args: [
        'exec',
        '--ephemeral',
        '--ignore-user-config',
        '--sandbox',
        'read-only',
        '--skip-git-repo-check',
        '--json',
        '--disable',
        'shell_tool',
        '--disable',
        'unified_exec',
        '--disable',
        'multi_agent',
        '--disable',
        'plugins',
        '--disable',
        'hooks',
        '-c',
        'web_search="disabled"',
        '-c',
        'model_reasoning_effort="low"',
        ...m,
        '-',
      ],
      stdin: prompt,
    }
  if (p.provider === 'claudePlan')
    return {
      args: [
        ...claudeSafe,
        '-p',
        '--tools',
        '',
        '--strict-mcp-config',
        '--disable-slash-commands',
        '--permission-mode',
        'dontAsk',
        '--no-session-persistence',
        '--max-turns',
        '1',
        '--output-format',
        'json',
        ...m,
      ],
      stdin: prompt,
    }
  if (fmt === 'claude')
    return {
      args: [
        '--bare',
        '-p',
        '--tools',
        '',
        '--no-session-persistence',
        '--max-turns',
        '1',
        '--max-budget-usd',
        String(reservation(p, prompt)),
        '--output-format',
        'json',
        ...m,
      ],
      stdin: prompt,
    }
  if (win && prompt.length > 14000 && !(fmt === 'kimi' && kimiStdin))
    throw Error('CLI 参数过长，请减少上下文或切换模型')
  if (fmt === 'kimi') {
    const file = join(dir, 'omniteam.md')
    writeFileSync(
      file,
      '---\nname: omniteam\ndescription: Text only task\ntools: []\nsubagents: []\n---\nOnly answer the supplied prompt. No tool use.\n',
      { flag: 'wx' },
    )
    return {
      args: [
        '--agent-file',
        file,
        '--skills-dir',
        dir,
        '--output-format',
        'stream-json',
        ...m,
        '--prompt',
        kimiStdin ? '--stdin' : prompt,
      ],
      stdin: kimiStdin ? prompt : undefined,
    }
  }
  if (fmt === 'zcode') {
    if (p.model) throw Error('请在 Zcode 官方工具中选择模型')
    return {
      args: [
        '--cwd',
        dir,
        '--mode',
        'plan',
        '--workflow-mode',
        'disabled',
        '--disallowed-tools',
        blockedTools,
        // CLI 0.18 requires headless browsing for any browser-state flag. Leave both off.
        '--no-color',
        '--json',
        '--prompt',
        prompt,
      ],
    }
  }
  throw Error('不支持的 CLI')
}
export function readCli(p: Profile, stdout: string): Receipt {
  const fmt = services[p.provider][2]
  let text = '',
    usage: any = {},
    model: string | undefined
  try {
    if (fmt === 'codex' || fmt === 'kimi') {
      for (const line of stdout.trim().split(/\r?\n/)) {
        if (!line.trim()) continue
        const e = JSON.parse(line)
        if (
          e.type === 'turn.failed' ||
          e.tool_calls?.length ||
          e.role === 'tool' ||
          ['command_execution', 'mcp_tool_call', 'file_change'].includes(e.item?.type)
        )
          throw Error()
        if (e.type === 'item.completed' && e.item?.type === 'agent_message') text = e.item.text
        if (e.role === 'assistant' && typeof e.content === 'string') text = e.content
        if (typeof e.model === 'string') model = e.model.slice(0, 100)
        if (e.usage) usage = e.usage
      }
    } else {
      const e = JSON.parse(stdout)
      if (e.is_error || e.error || ['failed', 'error', 'cancelled'].includes(e.projection?.status))
        throw Error()
      text = fmt === 'claude' ? e.result : e.response
      usage = e.usage ?? {}
      if (fmt === 'zcode' && usage.source != null) {
        usage =
          usage.source === 'provider'
            ? {
                input_tokens: usage.inputTokens ?? usage.input_tokens,
                output_tokens: usage.outputTokens ?? usage.output_tokens,
                cached_input_tokens: usage.cacheReadTokens ?? usage.cached_input_tokens,
              }
            : {}
      }
      if (typeof e.model === 'string') model = e.model.slice(0, 100)
    }
    if (typeof text !== 'string' || !text.trim()) throw Error()
  } catch {
    throw Error('CLI 没有返回有效的纯文本结果，请检查登录和 CLI 版本')
  }
  let input = numeric(usage.input_tokens ?? usage.prompt_tokens)
  if (fmt === 'claude' && input != null)
    input +=
      (numeric(usage.cache_read_input_tokens) ?? 0) + (numeric(usage.cache_creation_input_tokens) ?? 0)
  return {
    text,
    model,
    input,
    output: numeric(usage.output_tokens ?? usage.completion_tokens),
    cached: numeric(usage.cached_input_tokens ?? usage.cache_read_input_tokens),
  }
}
export async function callCli(
  p: Profile,
  prompt: string,
  key: string | undefined,
  signal: AbortSignal,
  proxy?: string,
  dataRoot?: string,
) {
  const [name, , fmt] = services[p.provider]
  const exe = binary(fmt, p.binary)
  const env = codexEnvironment(p, environment(proxy), dataRoot)
  if (fmt === 'codex') {
    const status = await codexStatus(exe, AbortSignal.any([signal, AbortSignal.timeout(12000)]), env)
    if (status !== codexReady) throw new CodexSetupError(status, p.separateLogin)
  }
  if (p.provider === 'claudePlan') {
    const status = await checkClaude(exe, AbortSignal.any([signal, AbortSignal.timeout(12000)]))
    if (status !== claudeReady) throw Error(status)
  }
  if (p.provider === 'claudeCode') {
    if (!key) throw Error('Claude Code 的 API 连接需要 API Key')
    env.ANTHROPIC_API_KEY = key
  }
  const dir = mkdtempSync(join(tmpdir(), 'omniteam-cli-'))
  try {
    let kimiStdin = false
    if (fmt === 'kimi') {
      const help = await command(
        exe,
        ['--help'],
        dir,
        env,
        AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      )
      if (
        help.code !== 0 ||
        !help.stdout.includes('--agent-file') ||
        !help.stdout.includes('--skills-dir')
      )
        throw Error('请升级 Kimi Code 以支持独立无工具角色')
      kimiStdin = /(?:^|\s)--stdin(?:\s|$)/m.test(help.stdout)
    }
    const { args, stdin } = invocation(p, prompt, dir, kimiStdin)
    const childEnv = fmt === 'zcode' ? prepareZcode(dir, env) : env
    const r = await command(exe, args, dir, childEnv, signal, stdin)
    if (r.code !== 0) {
      if (fmt === 'codex' && deniedAtStartup(r.stderr))
        throw new CodexSetupError(codexRestricted, p.separateLogin)
      const reason = /os error 5|access is denied|permission denied|拒绝访问/i.test(r.stderr)
        ? '，CLI 无权初始化本地目录，请在正常桌面中检查官方 CLI 能否启动'
        : /429|rate limit|usage limit/i.test(r.stderr + r.stdout)
          ? '，可能已达到用量限制'
          : /timeout|timed out|connect/i.test(r.stderr)
            ? '，请检查网络与代理'
            : '，请检查版本、模型和官方登录状态'
      throw Error(name + ' 退出码 ' + r.code + reason)
    }
    return readCli(p, r.stdout)
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 2 })
  }
}
