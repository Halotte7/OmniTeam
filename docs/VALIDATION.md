# v0.2.0 verification notes · 验证记录

Preview tested on Windows 11 x64 with Node.js 24, Git for Windows, Microsoft Edge WebView2 and an installed Codex CLI. These are observations from development runs. Model outputs and timing vary. No response simulator is shipped in the application.

## Native Windows release checks

On Windows 11 x64 the standard per-user installation registered v0.2.0, created both requested shortcuts and opened the installed `OmniTeam.exe` with the bundled worker. Both shortcuts target the EXE with no arguments. We compared the executable, runtime, UI and worker with the release build. A fresh test profile isolates application data while keeping the existing official Codex login. No API keys were configured.

- A fixed-message verification succeeded using Codex CLI 0.159.3 with ChatGPT. The official quota query reached the settings UI and the matching run's floating monitor. Values were excluded from the public recording.
- The planner, analyst and reviewer completed a separate arithmetic task with three successful subscription receipts, no API calls and no files.
- The recorded writing task used four successful subscription calls. Parallel worker requests overlapped for 10,996 ms. The destination was empty at approval. Both files matched the reviewed drafts after approval.
- 50 automated tests passed. Native UI smoke checks covered role restrictions, project search, follow-up defaults, changed-reference rejection, pause, stop, recovery, encrypted credential storage, theme persistence, task-level receipts and approval. Layout checks examined 19 views, including a 320 px viewport, long input, 200% CSS zoom and mirrored layout. These are display stress tests. The product language is Simplified Chinese.
- A separate disposable setup verified the portable archive and installer, window startup, file comparison and removal. The standard per-user installation was kept for use.

## Real provider runs

The first row covers this release. The following rows retain earlier v0.1 integration observations.

| Path | Roles and result | Input / output tokens reported |
| --- | --- | --- |
| v0.2.0 installed EXE with bundled runtime, ChatGPT | 4 calls, independent parallel work and verified approval | 54,016 / 425 |
| Codex CLI via ChatGPT, engine | Leader → two parallel authors → reviewer, 2 files approved | 53,872 / 382 |
| Codex CLI via ChatGPT, Windows UI with installed Node.js | 4 successful calls, pending diff approved, both files verified byte-for-byte | 53,890 / 406 |
| Ollama 0.40.24, Qwen2.5 1.5B, engine | 3 local calls with schema-constrained output, one verified file | 1,278 / 201 |
| Ollama, native WebView2 and bundled worker | 3 local calls, monitor denied approval, workspace accepted, file matched | 1,312 / 221 |
| Qwen2.5 1.5B → Codex CLI | 2 local calls, 1 subscription review, 0 paid API calls, exact content verified | 14,327 / 270 |

The [video](media/OmniTeam-demo.mp4) uses recorded frames from the Windows desktop, with waiting periods shortened and the monitor placed beside the workspace. Capture and editing scripts are included. The two worker dispatches started 14 ms apart and overlapped for 10.996 seconds. See [anonymized receipts](media/codex-receipts.json), [workspace](media/workspace.png), [parallel work](media/team.png), [monitor](media/monitor.png), [approval](media/approval.png) and [usage](media/usage.png). The final H.264 export decoded through all 768 frames at 1920 × 1080 and 24 fps.

### A real rejection

In the first mixed-provider run, the small local model included a final period in `greeting.txt`. The reviewer detected it. Twice the revising model claimed to have removed it while returning the original text. The reviewer rejected all three versions. The engine stopped after seven calls and left the project untouched. A regression test now requires the actual contents of specifically requested files to change before the next review. A follow-up run placed the required literal on a separate line in the goal and verified the exact approved text on disk.

The small model also repeated placeholder descriptions from the first protocol. Prompts now describe fields instead of providing copyable example answers. The engine rejects known placeholders. Neither safeguard makes model review infallible. Check the diff.

## Reproduction

Run these commands from the repository root after `npm ci`. Ordinary tests require no model credentials.

```powershell
npm run check
npm test
npm run smoke
npm run dist
npm run verify:install
npm run verify:install -- --user-location
node scripts/layout.mjs
```

The automated suite exercises route scoring and cooldown, hard limits, concurrent reservations, local-only restrictions, HTTP request/response contracts, child cancellation, DAG validation, simultaneous drafts, conflicting files, reviewer rejection, failed revisions, approval, path safety, real Git worktrees and crash recovery. The smoke fixture binds a free loopback port for the test only. It checks both windows, key storage, selection, role and memory persistence, controls, monitor access restrictions, restart and approval.

A real Ollama installation can be tested separately on the standard port. These tests use disposable projects.

```powershell
npm run local -- qwen2.5:1.5b
npm run local:win -- qwen2.5:1.5b
```

**The following optional commands consume your own subscription usage.** Run them only if you intend to send the built-in example to the official Codex CLI. Use a dedicated development account. The recording script replaces the screenshots under `docs/media`. The two native subscription checks require the matching release installed in the default per-user directory or the location selected by `OMNI_VERIFY_DIR`.

```powershell
npm run live -- --confirm-subscription
npm run local -- qwen2.5:1.5b --codex-review --confirm-subscription
npm run verify:codex -- --release --quota --probe --confirm-subscription
node scripts/record.mjs --confirm-subscription
```

To edit the captured example, set `FFMPEG` to your local FFmpeg executable and run `node scripts/video.mjs` with the printed capture directory. The capture program records only the two test surfaces.

## What remains unverified

- No paid HTTP account or Claude Code, Kimi Code or Zcode subscription was used. CLI argument/response contracts and HTTP fixtures cannot guarantee every model, account tier or region. The official Claude Code 2.1.353 executable accepted the restricted flags and refused a request in a blank, unauthenticated profile.
- Windows denied CLI initialization and temporary writes from one restricted development directory, even though login status reported ChatGPT. The same runtime worked under the standard user installation location. A setup test started from the restricted development tree also failed and rolled back. Standard user staging passed. Other devices can enforce different policies. No security settings or credential files were changed to resolve this.
- The alternate login directory was tested for initialization, isolation and refusal of directory links. A fresh interactive OAuth sign-in still needs a user to complete the official browser flow.
- Code signing, SmartScreen reputation, upgrades across Windows versions, non-Windows packaging and prolonged unattended operation were not verified. Quota availability depends on the official CLI and account. Actual API charges can only be displayed when the provider reports them.

## 中文结论

Windows 当前用户安装版直接启动内置运行时，已完成真实 ChatGPT 订阅试运行、额度查询、三角色计算任务和四角色并行文件交付。已核对开始菜单与桌面快捷方式。受保护目录的权限限制仍可能阻止程序执行。其他厂商的付费账号和独立账号的首次浏览器登录尚未实测。
