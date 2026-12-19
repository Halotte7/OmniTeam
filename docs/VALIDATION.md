# v0.3.1 verification notes · 验证记录

Preview tested on Windows 11 x64 with Node.js 24, Git for Windows, Microsoft Edge WebView2 and an installed Codex CLI. These are observations from development runs. Model outputs and timing vary. No response simulator is shipped in the application.

## 0.3.1 · Startup and adapter verification

- Windows 11 x64, 66 automated checks passed. The standard current-user install upgraded from 0.3.0. All 19 installed files matched the build. Both shortcuts target `OmniTeam.exe` without arguments. The installed application detected the existing ChatGPT login, obtained the official quota window and completed a single fixed subscription check in an empty test profile.
- Four fresh profiles covered signed out, missing `CODEX_HOME`, a file in place of the home directory, and no CLI found. Each was tested at 320, 800 and 1280 px. Opening and dismissing the separate sign-in confirmation left the original path alone. Rechecking after creating the missing folder switched to the normal login action. Settings visits kept the draft, and both quota and test calls were refused while unavailable.
- Separate upgrades from the published 0.2.0 and 0.3.0 installers preserved pending approval, theme, memory, model and call count. The test for 0.3.0 obtains the shared-content preview before dispatch. Neither upgrade approved or replayed the job. Both checked the actual file after approval, portable launch and test uninstall.
- The official Kimi Code 2.9.1 executable and the CLI 0.18.0 entry from the [ZCode 4.0.0 package](https://github.com/zai-org/ZCode/releases/tag/v4.0.0) ran in disposable profiles against a local Chat Completions fixture. Each sent one tool-free request and returned the expected text. Kimi reported no token counts. ZCode returned the fixture's 31 input, 4 output and 0 cache-read tokens. These numbers test parsing only. No commercial account was used for either test.
- The old ZCode invocation failed before dispatch because browser state flags require headless browsing. After removing the flag, the endpoint still saw 14 additional session and task tools. With the current project settings and tool exclusions the endpoint saw none. ZCode stored the session database under the temporary run directory. This check covered the official CLI code through Node, not a separately built Windows single-executable CLI or arbitrary personal extensions.

Run `node scripts/first-run.mjs` with the installed app and official Codex CLI. Pass `--without-cli` on a machine where removing the CLI from the test process PATH hides it completely. Use `--snapshots` to save views under `.cache/`. The script supplies disposable login directories and never starts interactive authentication.

## 0.3.0 · Native Windows release checks

On Windows 11 x64 the standard per-user installation upgraded from v0.2.0 to v0.3.0, preserved both requested shortcuts and opened the installed `OmniTeam.exe` with the bundled worker. Both shortcuts target the EXE with no arguments. All 19 shipped files matched the release build. Minimizing and launching again restored the original workspace, which showed an existing ChatGPT login. An earlier task still matched both of its delivered files. A fresh test profile isolates application data while keeping the existing official Codex login. No API keys were configured.

- A fixed-message verification succeeded using Codex CLI 0.159.3 with ChatGPT. The official quota query reached the settings UI and the matching run's floating monitor. Values were excluded from the public recording.
- The planner, analyst and reviewer completed a separate arithmetic task with three successful subscription receipts, no API calls and no files.
- The recorded writing task used four successful subscription calls. Parallel worker requests overlapped for 11,811 ms. The destination was empty at approval. Both files matched the reviewed drafts after approval.
- 62 automated tests passed. Native UI smoke checks covered role restrictions, project search, follow-up defaults, changed-reference rejection, pause, stop, recovery, encrypted credential storage, theme persistence, task-level receipts and approval. Layout checks examined 19 views, including a 320 px viewport, long input, 200% CSS zoom and mirrored layout. These are display stress tests. The product language is Simplified Chinese.
- An isolated setup installed the published v0.2.0 build and created a pending approval with a loopback fixture, then upgraded in place. Theme, project memory, model, call count and approval survived. No model request was replayed and no file appeared before explicit approval. Read-back, removal and an unchanged user registration were checked. The portable ZIP was also extracted and launched.
- In a separate WebView2 smoke run, changing an input while the confirmation window was open blocked dispatch with zero provider requests. Re-preview showed the new contents. Tests covered changes before and during approval, an edited or missing delivery, preview-only reports, and rejection of a forged save.
- The installed application ran [local Qwen planning and drafting with a ChatGPT review](media/mixed-receipts.json) and a [fully local Qwen team](media/local-receipts.json). Both produced exactly the 14 requested characters, saved only on approval and exported a summary matching the preview with no project goal or file name.

## Real provider runs

The first three rows cover v0.3.0. The remaining rows retain earlier v0.2 and v0.1 observations.

| Path | Roles and result | Input / output tokens reported |
| --- | --- | --- |
| v0.3.0 installed EXE, ChatGPT | 4 subscription calls, two simultaneous specialists and two verified files | 54,070 / 465 |
| v0.3.0 installed EXE, Qwen2.5 1.5B → ChatGPT | 2 local calls, 1 subscription review, approved text and report verified | 14,225 / 292 |
| v0.3.0 installed EXE, Ollama 0.40.24 | 3 Qwen2.5 1.5B calls, no external model call, approved text and report verified | 1,213 / 246 |
| v0.2.0 installed EXE with bundled runtime, ChatGPT | 4 calls, independent parallel work and verified approval | 54,016 / 425 |
| Codex CLI via ChatGPT, engine | Leader → two parallel authors → reviewer, 2 files approved | 53,872 / 382 |
| Codex CLI via ChatGPT, Windows UI with installed Node.js | 4 successful calls, pending diff approved, both files verified byte-for-byte | 53,890 / 406 |
| Ollama 0.40.24, Qwen2.5 1.5B, engine | 3 local calls with schema-constrained output, one verified file | 1,278 / 201 |
| Ollama, native WebView2 and bundled worker | 3 local calls, monitor denied approval, workspace accepted, file matched | 1,312 / 221 |
| Qwen2.5 1.5B → Codex CLI | 2 local calls, 1 subscription review, 0 paid API calls, exact content verified | 14,327 / 270 |

The [video](media/OmniTeam-demo.mp4) uses recorded frames from the Windows desktop, with waiting periods shortened and the monitor placed beside the workspace. Capture and editing scripts are included. The two worker dispatches started 21 ms apart and overlapped for 11.811 seconds. See [anonymized receipts](media/codex-receipts.json), [workspace](media/workspace.png), [parallel work](media/team.png), [monitor](media/monitor.png), [approval](media/approval.png) and [usage](media/usage.png). The final H.264 export decoded through all 768 frames at 1920 × 1080 and 24 fps.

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

For the optional upgrade test, download the [0.3.0 installer](https://github.com/Halotte7/OmniTeam/releases/download/v0.3.0/OmniTeam-0.3.0-Setup-x64.exe) into `release/v0.3.0/` and run `npm run verify:install -- --user-location --upgrade-0.3.0`. To test [0.2.0](https://github.com/Halotte7/OmniTeam/releases/download/v0.2.0/OmniTeam-0.2.0-Setup-x64.exe), use `release/v0.2.0/` and `--upgrade-0.2.0`. Each test checks the original SHA-256 before using it. It uses disposable installers, application data and a loopback fixture. It leaves the actual application profile alone.

The automated suite exercises route scoring and cooldown, hard limits, concurrent reservations, local-only restrictions, HTTP request/response contracts, child cancellation, DAG validation, simultaneous drafts, conflicting files, reviewer rejection, failed revisions, approval, path safety, real Git worktrees and crash recovery. The smoke fixture binds a free loopback port for the test only. It checks both windows, key storage, selection, role and memory persistence, controls, monitor access restrictions, restart and approval.

A real Ollama installation can be tested separately on the standard port. These tests use disposable projects.

```powershell
npm run local -- qwen2.5:1.5b
npm run local:win -- qwen2.5:1.5b
npm run verify:mixed -- qwen2.5:1.5b --local-only
```

The two `verify:mixed` modes use the installed native application, an empty test project and a local model. To use a nonstandard loopback port, set `OMNI_OLLAMA_PORT` for these tests. They save example screenshots and a limited receipt under `.cache/`.

**The following optional commands consume your own subscription usage.** Run them only if you intend to send the built-in example to the official Codex CLI. Use a dedicated development account. The recording script replaces the screenshots under `docs/media`. Native checks require the matching release installed in the default per-user directory or the location selected by `OMNI_VERIFY_DIR`.

```powershell
npm run live -- --confirm-subscription
npm run local -- qwen2.5:1.5b --codex-review --confirm-subscription
npm run verify:codex -- --release --quota --probe --confirm-subscription
npm run verify:mixed -- qwen2.5:1.5b --confirm-subscription
node scripts/record.mjs --confirm-subscription
```

To edit the captured example, set `FFMPEG` to your local FFmpeg executable and run `node scripts/video.mjs` with the printed capture directory. The capture program records only the two test surfaces.

## What remains unverified

- No paid HTTP account or Claude Code, Kimi Code or Zcode subscription was used. CLI argument/response contracts and HTTP fixtures cannot guarantee every model, account tier or region. The official Claude Code 2.1.353 executable accepted the restricted flags and refused a request in a blank, unauthenticated profile.
- Windows denied CLI initialization and temporary writes from one restricted development directory, even though login status reported ChatGPT. The same runtime worked under the standard user installation location. A setup test started from the restricted development tree also failed and rolled back. Standard user staging passed. Other devices can enforce different policies. No security settings or credential files were changed to resolve this.
- The alternate login directory was tested for initialization, isolation and refusal of directory links. A fresh interactive OAuth sign-in still needs a user to complete the official browser flow.
- Code signing, SmartScreen reputation, upgrades across Windows versions, non-Windows packaging and prolonged unattended operation were not verified. Quota availability depends on the official CLI and account. Actual API charges can only be displayed when the provider reports them.

## 中文结论

0.3.1 已从默认安装目录使用真实 ChatGPT 登录查询额度，并完成一次订阅验证。空账户、登录目录缺失、同名文件占位和找不到 CLI 共 4 种状态均已验证，覆盖 12 个视图。0.2.0、0.3.0 两条升级路径都保留待审批任务。Kimi Code 与 ZCode 的命令和用量解析使用本地测试服务验证，真实套餐尚未验证。下述多角色实测和演示来自 0.3.0。

Windows 当前用户安装版直接启动内置运行时，已完成真实 ChatGPT 订阅试运行、额度查询、三角色计算任务和四角色并行文件交付。两位成员的请求重叠 11.811 秒。混合团队与全本地团队独立验收通过。已核对开始菜单与桌面快捷方式、最小化后的再次启动、旧版审批保留和两份旧稿。受保护目录的权限限制仍可能阻止程序执行。其他厂商的付费账号和独立账号的首次浏览器登录尚未实测。
