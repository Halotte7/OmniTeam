import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, readdirSync, realpathSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  command,
  binary,
  environment,
  invocation,
  prepareZcode,
  readCli,
  codexBins,
  claudePlanStatus,
} from '../src/providers/cli'
import { mkdirSync, writeFileSync } from 'node:fs'
import {
  defaultProfile,
  claudeReady,
  codexRestricted,
  codexReady,
  codexBlocked,
  codexHomeInvalid,
  codexSignIn,
  codexApi,
  codexUnknown,
  available,
  needsSeparateLogin,
} from '../src/shared'
import { classifyCodexLogin, codexEnvironment, deniedAtStartup } from '../src/providers/codex'

test('Codex login refuses a blocked home, an API key and unverified status', () => {
  const read = (stderr: string, code: number | null = 0) =>
    classifyCodexLogin({ code, stderr, stdout: '' })
  const warning =
    'WARNING: proceeding, even though we could not create PATH aliases: 拒绝访问。 (os error 5)'
  const success = 'Logged in using ChatGPT'
  assert.equal(read(success), codexReady)
  assert.equal(read(success, null), codexUnknown)
  assert.equal(read('Logged in using an API key - hidden'), codexApi)
  assert.equal(read('Not logged in', 1), codexSignIn)
  assert.equal(read(warning + '\r\n' + success), codexRestricted)
  assert.equal(read(warning + '\nNot logged in', 1), codexBlocked)
  assert.equal(
    read('WARNING: failed to clean up stale arg0 temp dirs: os error 5\n' + success),
    codexReady,
  )
  assert.equal(available(defaultProfile('id'), codexRestricted), false)
  assert.equal(
    deniedAtStartup('Error: failed to initialize in-process app-server client: Access is denied.'),
    true,
  )
  assert.equal(deniedAtStartup('Unrelated access is denied'), false)
})
test('An invalid CODEX_HOME can use private login without exposing or creating the original path', () => {
  for (const reason of ['does not exist', 'is not a directory']) {
    const stderr =
      'Error loading configuration: CODEX_HOME points to "private-dir", but that path ' + reason
    const status = classifyCodexLogin({ code: 1, stdout: '', stderr })
    assert.equal(status, codexHomeInvalid)
    assert.ok(!status.includes('private-dir'))
    assert.ok(needsSeparateLogin(status))
    assert.equal(available(defaultProfile('id'), status), false)
  }
  assert.equal(
    classifyCodexLogin({ code: 1, stdout: '', stderr: 'A project path does not exist' }),
    codexUnknown,
  )
  assert.equal(needsSeparateLogin(codexUnknown), false)
})

test('Private Codex login stays in app data without copying credentials or changing user environment', (t) => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'omni-account-')))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 2 }))
  const e = { CODEX_HOME: 'user-cli', PATH: 'local' }
  const p = defaultProfile('id')
  assert.equal(codexEnvironment(p, e, root), e)
  const isolated = { ...p, separateLogin: true }
  const fresh = codexEnvironment(isolated, e, root)
  assert.equal(fresh.CODEX_HOME, join(root, '.codex-cli'))
  assert.equal(e.CODEX_HOME, 'user-cli')
  assert.deepEqual(readdirSync(fresh.CODEX_HOME!), [])
  assert.throws(() => codexEnvironment(isolated, e))
  assert.equal(codexEnvironment({ ...isolated, provider: 'claudePlan' }, e, root), e)
  rmSync(fresh.CODEX_HOME!, { recursive: true })
  const outside = realpathSync.native(mkdtempSync(join(tmpdir(), 'omni-other-')))
  t.after(() => rmSync(outside, { recursive: true, force: true, maxRetries: 2 }))
  symlinkSync(outside, fresh.CODEX_HOME!, process.platform === 'win32' ? 'junction' : 'dir')
  assert.throws(() => codexEnvironment(isolated, e, root), /普通目录/)
})
test('CLI argument policy keeps keys out, disables tools and never enables unattended writes', () => {
  const p = defaultProfile('p')
  const { args, stdin } = invocation(p, 'PROMPT', '')
  assert.ok(args.includes('read-only'))
  assert.ok(!args.includes('PROMPT'))
  assert.equal(stdin, 'PROMPT')
  assert.ok(!Object.keys(environment()).some((k) => /TOKEN|API_KEY/.test(k)))
  const dir = mkdtempSync(join(tmpdir(), 'cli-test-'))
  try {
    invocation({ ...p, provider: 'kimiCode' }, 'task', dir)
    assert.match(readFileSync(join(dir, 'omniteam.md'), 'utf8'), /tools: \[\]/)
    assert.ok(invocation({ ...p, provider: 'zcode' }, 'task', dir).args.includes('plan'))
    assert.ok(invocation({ ...p, provider: 'claudeCode' }, 'task', dir).args.includes('--bare'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
test('JSONL consumes final message, not reasoning or progress, rejects tool events', () => {
  const p = defaultProfile('p')
  const r = readCli(
    p,
    '{"type":"item.completed","item":{"type":"reasoning","text":"private"}}\n{"type":"item.completed","item":{"type":"agent_message","text":"ok"}}\n{"type":"turn.completed","usage":{"input_tokens":20,"output_tokens":3}}',
  )
  assert.equal(r.text, 'ok')
  assert.equal(r.input, 20)
  assert.throws(() => readCli(p, '{"type":"item.started","item":{"type":"command_execution"}}'))
  assert.equal(readCli({ ...p, provider: 'kimiCode' }, '{"role":"assistant","content":"hi"}').text, 'hi')
  assert.equal(readCli({ ...p, provider: 'zcode' }, '{"response":"hi"}').input, undefined)
  assert.equal(
    readCli({ ...p, provider: 'claudeCode' }, '{"result":"hi","total_cost_usd":5}').actualUsd,
    undefined,
  )
})
test('abort stops a real process tree', async () => {
  const ctrl = new AbortController()
  const r = command(
    process.execPath,
    ['-e', 'setInterval(()=>{},1000)'],
    tmpdir(),
    environment(),
    ctrl.signal,
  )
  setTimeout(() => ctrl.abort(), 150)
  await assert.rejects(r, { name: 'AbortError' })
})

test('official npm installs resolve a native Codex binary for the Windows host architecture', () => {
  const bins = codexBins('npm', 'x64')
  assert.ok(
    bins.includes(
      join(
        'npm',
        'node_modules',
        '@openai',
        'codex',
        'node_modules',
        '@openai',
        'codex-win32-x64',
        'vendor',
        'x86_64-pc-windows-msvc',
        'bin',
        'codex.exe',
      ),
    ),
  )
  assert.equal(codexBins('npm', 'ia32').length, 0)
  assert.ok(
    codexBins('npm', 'arm64').every(
      (p) => p.includes('aarch64-pc-windows-msvc') && p.endsWith('codex.exe'),
    ),
  )
})

test('Claude plan requires an authenticated first-party subscription and cannot inherit API credentials', () => {
  const plan = {
    loggedIn: true,
    authMethod: 'claude.ai',
    apiProvider: 'firstParty',
    subscriptionType: 'pro',
  }
  assert.equal(claudePlanStatus(JSON.stringify(plan)), claudeReady)
  for (const override of [
    { loggedIn: false },
    { authMethod: 'api_key' },
    { authMethod: 'oauth_token' },
    { apiProvider: 'bedrock' },
    { apiKeySource: 'user' },
    { subscriptionType: null },
  ]) {
    assert.notEqual(claudePlanStatus(JSON.stringify({ ...plan, ...override })), claudeReady)
  }
  assert.notEqual(claudePlanStatus('invalid'), claudeReady)
  const { args, stdin } = invocation(defaultProfile('sub', 'claudePlan'), 'text', '')
  for (const flag of [
    '--safe-mode',
    '--restricted',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--tools',
    'dontAsk',
  ])
    assert.ok(args.includes(flag))
  assert.ok(!args.includes('--bare'))
  assert.equal(stdin, 'text')
  assert.equal(environment().ANTHROPIC_API_KEY, undefined)
  const r = readCli(
    defaultProfile('sub', 'claudePlan'),
    '{"result":"ok","total_cost_usd":0.09,"usage":{"input_tokens":19,"output_tokens":7}}',
  )
  assert.equal(r.actualUsd, undefined)
  assert.equal(r.input, 19)
})

test('Zcode uses configured model only and modern Kimi sends long inputs over stdin', () => {
  const zcode = defaultProfile('z', 'zcode')
  const args = invocation(zcode, 'goal', '').args
  assert.ok(!args.some((arg) => arg.includes('browser')))
  assert.ok(!args.includes('--model'))
  assert.throws(() => invocation({ ...zcode, model: 'unsupported' }, 'goal', ''))
  assert.throws(() => readCli(zcode, '{"response":"stale","projection":{"status":"failed"}}'))
  const dir = mkdtempSync(join(tmpdir(), 'kimi-test-'))
  try {
    const prompt = 'long context'.repeat(2000)
    const req = invocation(defaultProfile('k', 'kimiCode'), prompt, dir, true)
    assert.equal(req.stdin, prompt)
    assert.ok(req.args.includes('--stdin') && !req.args.includes(prompt))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('ZCode CLI 0.18.0 keeps its browser off, disables session tools and isolates run data', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'zcode-test-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 2 }))
  const { args } = invocation(defaultProfile('z', 'zcode'), 'literal goal', cwd)
  assert.equal(args[args.indexOf('--mode') + 1], 'plan')
  assert.equal(args[args.indexOf('--workflow-mode') + 1], 'disabled')
  const tools = args[args.indexOf('--disallowed-tools') + 1].split(' ')
  for (const tool of [
    'Read',
    'Write',
    'Bash',
    'SendMessage',
    'TaskOutput',
    'TaskStop',
    'TodoRead',
    'TodoWrite',
    'ListSessions',
    'ReadSession',
    'CreateSession',
    'ForkSession',
    'SendToSession',
    'WaitSessions',
    'InterruptSession',
    'RenameSession',
    'ListModels',
  ])
    assert.ok(tools.includes(tool), tool)
  const env = prepareZcode(cwd, { PATH: 'cli-path' })
  assert.equal(env.PATH, 'cli-path')
  for (const k of ['ZCODE_STORAGE_DIR', 'ZCODE_SESSION_DB_PATH', 'ZCODE_LOG_DIR'])
    assert.ok(env[k]?.startsWith(join(cwd, 'runtime')))
  assert.equal(env.ZCODE_DATA_BASE_DIR, undefined)
  const cfg = JSON.parse(readFileSync(join(cwd, 'zcode.json'), 'utf8'))
  for (const option of ['hooks', 'plugins', 'skills']) assert.equal(cfg[option].enabled, false)
  assert.equal(cfg.features.mcp, false)
  assert.equal(cfg.features.subagent, false)
  assert.equal(cfg.memory.use, false)
  assert.equal(readFileSync(join(cwd, '.env'), 'utf8'), '')
  assert.throws(() => prepareZcode(cwd, {}))
})

test(
  'ZCode desktop bundle is never launched as a console program',
  { skip: process.platform !== 'win32' },
  (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'zcode-exe-'))
    t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 2 }))
    mkdirSync(join(dir, 'resources', 'glm'), { recursive: true })
    writeFileSync(join(dir, 'resources', 'glm', 'zcode.cjs'), '')
    const gui = join(dir, 'ZCode.exe')
    writeFileSync(gui, '')
    assert.throws(() => binary('zcode', gui), /独立的 ZCode CLI/)
    const cli = join(dir, 'zcode-windows-x64.exe')
    writeFileSync(cli, '')
    assert.equal(binary('zcode', cli), realpathSync(cli))
  },
)

test('ZCode maps provider-reported token fields and leaves missing totals unknown', () => {
  const p = defaultProfile('z', 'zcode')
  const read = (usage: object) =>
    readCli(p, JSON.stringify({ response: 'OK', projection: { status: 'idle' }, usage }))
  const result = read({
    source: 'provider',
    inputTokens: 31,
    outputTokens: 4,
    cacheReadTokens: 0,
    totalTokens: 35,
  })
  assert.equal(result.input, 31)
  assert.equal(result.output, 4)
  assert.equal(result.cached, 0)
  assert.equal(result.actualUsd, undefined)
  assert.equal(read({ totalTokens: 35 }).input, undefined)
  assert.equal(read({ source: 'estimated', inputTokens: 100 }).input, undefined)
  assert.equal(read({ input_tokens: 10 }).input, 10)
})
