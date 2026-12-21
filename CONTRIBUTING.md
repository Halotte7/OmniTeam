# Contributing · 贡献指南

We welcome small, testable changes to OmniTeam. English and Chinese are both welcome. Start with an issue describing the expected outcome, operating system and a minimal reproduction with synthetic data.

## Development

Use Node.js 24, npm and Git. The Windows host also requires .NET Framework 4.x, WebView2, Windows PowerShell, curl and tar. The first build downloads versioned runtime archives and checks their hashes before extraction.

```powershell
npm ci
npm run check
npm test
npm run smoke
npm start
```

If npm reports `EPERM` for its own cache during setup, run `npm ci --cache .cache/npm` from a writable checkout. This selects a cache for that command only.

After smoke, run the relevant native checks. `npm run verify:experience` covers navigation, draft isolation, previewing a result while busy, file approval, and reading or saving the answer. Add `-- --long-list` to check keyboard navigation and paging across 22 tasks. Both modes use loopback inference in an isolated profile.

Run `npm run verify:budget` to exercise multi-select, decimal budgets, per-role assignments and the final confirmation screen with synthetic credentials. `npm run verify:api-flow` creates a disposable test worker with a fixed transport and a fresh database, then drives the native UI through an approved file write. Both checks run without paid inference. Keep fixtures out of production entry points.

`npm run verify:monitor` checks member filters, privacy and links from messages to receipts. `npm run verify:workflow` covers memory sharing, recovery and renewed call limits. `npm run verify:continuity` covers nested questions, frozen memory and a fresh native session. `npm run verify:restart` forces worker termination. `npm run verify:soak -- 12` exercises repeated 40-call workflows locally. These checks require no model account. `npm run verify:autonomy` and `npm run verify:overnight` are separate opt-in checks using a real subscription and isolated public examples. See [verification](docs/VALIDATION.md) before running them.

The desktop smoke test uses a temporary profile and a loopback fixture on a dynamically assigned port. It leaves your running Ollama instance alone and uses no paid credentials. The npm build and test commands that need temporary files run in a subprocess with a disposable directory under `.cache/`. This keeps compiler and test files local to the checkout without changing the system temp settings.

Run `npm run fmt` before submitting changes. Keep the scope narrow and explain any changes to file permissions, transport, credential handling or price assumptions. For release work run `npm run dist` followed by `npm run verify:install` on a clean Windows x64 user profile. The latter installs a disposable copy in standalone mode and removes that test copy.

## Pull requests

1. Add a regression test that captures the behavior.
2. Separate provider authentication, cost class, execution and receipt parsing. Document the current official interface. Never import browser cookies, extract subscription credentials or infer a remaining balance.
3. Exercise failure, cancellation and missing data. Use local fixtures by default. Run real-provider commands only after explicitly opting into their account usage.
4. Update both READMEs and the affected guide. Describe which checks ran and which services were unavailable. Include anonymized screenshots for UI changes when appropriate.
5. Inspect `git diff --cached`. Exclude generated databases, workspace copies, CLI state, debug recordings, personal paths and keys. Contributions are made under the [MIT license](LICENSE).

## 提交前检查

建议一次只解决一个明确问题。先写能复现的测试，再实现和回归。新增模型时请列明官方认证、计费渠道、工具权限、失败行为和实测范围。未经授权不要调用真实账号，也不要在测试夹具中加入真实数据。桌面功能请同时检查主窗口与悬浮挂件。安全问题按 [安全说明](SECURITY.md) 私下报告。
