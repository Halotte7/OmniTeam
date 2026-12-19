import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, readdirSync, realpathSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  command,
  environment,
  invocation,
  readCli,
  codexBins,
  claudePlanStatus,
} from '../src/providers/cli'
import {
  defaultProfile,
  claudeReady,
  codexRestricted,
  codexReady,
  codexBlocked,
  codexSignIn,
  codexApi,
  codexUnknown,
  available,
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
  assert.ok(args.includes('--no-browser-state'))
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
