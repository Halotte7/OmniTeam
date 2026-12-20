# v0.4.0 verification notes · 验证记录

Preview tested on Windows 11 x64 with Node.js 24, Git for Windows, Microsoft Edge WebView2 and an installed Codex CLI. These are observations from development runs. Model outputs and timing vary. No response simulator is shipped in the application.

## 0.4.0 · Windows and team workflow

The Windows test application uses a new data directory for each scenario. Built-in fixtures listen only on loopback. They exercise the actual worker, scheduler, desktop bridge and windows but make no model calls. Live tests use public examples with no paid API budget. Results below distinguish the two.

### Offline checks

- The TypeScript suite covers provider eligibility, budgets, receipt matching, permissions, isolation, memory and approval. It reopens SQLite at each of ten successful steps of a run with a question, negotiation and revision. Recovered calls, messages and output must exactly match the uninterrupted graph. Another test exhausts eight calls, approves one more twice, and checks that prior arbitration is retained. The original API budget remains fixed.
- Five HTTP adapters take part in one workflow using an injected local transport. OpenAI Responses plans, Claude and Gemini work concurrently, a DeepSeek role answers a question and combines their output, and Qwen reviews. The test checks distinct request headers, forwarded content, receipts and unknown actual cost. It does not contact a vendor.
- The packaged worker test terminates three disposable processes, confirms that restarts send no requests, and performs two authorized resumptions. It checks two written files, duplicate requests, changed inputs, memory isolation and approval after relaunch.
- The load test runs a six-job graph with four simultaneous requests, pause and resume, eight contested files, two revisions and 40 total calls. It verifies every event, each receipt and the approved file bytes, then reopens the database.
- A path regression reproduced Windows Git metadata failures in a nested recovery directory. Short temporary names and a process-scoped long-path option allow the worktree to commit. For excessively deep Windows roots, isolated directories remain available without Git. No global Git setting is changed.

### Release evidence

- All **92 automated tests** passed on Windows. The packaged user interface was checked in 22 workflow views. Four clean start conditions covered twelve more views. The separate responsive suite covered 19 views, including 320 px width, 200% CSS zoom and mirrored layout. These counts include repeated views at different sizes. At 150% Windows scaling the live monitor measured 473 × 654, 555 × 768 and 723 × 999 physical pixels at its 85%, 100% and 130% settings. Its message count, sender, receiver and text matched the worker events. A click opened the same message and receipt in the main window. Concealment removed the goal and text from the monitor payload.
- Disposable upgrade tests passed from the published **0.2.0, 0.3.0 and 0.3.1** installers. Each kept a pending proposal, the previous call count, theme, model and project memory. None restarted work automatically. Every approved file was read back. The extracted portable ZIP, test uninstaller, dual-window launch and second-instance restore also passed.
- Across 100 consecutive loopback runs the same worker and SQLite profile handled 4,000 calls, 4,600 traceable exchange events and 800 approved files with up to four simultaneous requests. All checks passed after reopening the database. Including the delayed responses, elapsed time was 584.06 seconds. Of 4,496 local state reads, 95% took at most 95.7 ms. The slowest took 357.4 ms. The worker's SHA-256 matched the final installer payload. These timings describe one machine and test load, with no claim about multi-day uptime.
- A standard current-user upgrade from 0.3.1 to 0.4.0 also passed. All 19 installed files matched the Windows build by SHA-256. Desktop and Start menu shortcuts both launch the installed `OmniTeam.exe` directly. The installed EXE used a clean test profile, recognized an existing official ChatGPT login, displayed the quota window and completed a fixed opt-in subscription check. No quota values were recorded and no personal project was sent.
- The recorded native Windows example used the official ChatGPT login and an isolated loopback Ollama instance running Qwen2.5 1.5B. Both specialists were active together for **33.527 seconds**. The Designer asked about the announcement format, the Analyst replied, and the Designer used the answer. The Analyst also drafted a welcome message. This produced a real conflict on `welcome.md`. The Designer proposed a compromise, the leader settled it and the reviewer approved. Ten messages map to eight successful calls, six subscription and two local. The destination was empty until approval. Both saved files matched their previews byte for byte. This example used the default four-minute request timeout. It demonstrates communication and arbitration. The reviewer shared the leader’s provider in this task.
- A previous, separate attempt ran out of calls after negotiation. It did not write any files. This led to the opt-in extension workflow. The recorded example completed within the original allowance. Additional authorization is tested independently using loopback responses.
- The final Windows build also ran two fresh checks with a ten-minute timeout. A fully local Qwen run completed in three calls. A separate, strictly separated review used Qwen as planner and developer and an official Codex ChatGPT session for the reviewer only. In each case the directory remained empty before approval. The test read back exactly `Hello OmniTeam`, with no punctuation or newline. The exported report matched its preview and omitted both the task goal and file name.
- A pair of Node.js 24.24.0 loopback probes reproduced `UND_ERR_HEADERS_TIMEOUT` and `UND_ERR_BODY_TIMEOUT` after approximately 307 seconds with a 600-second signal. With the updated native transport the packaged worker kept **both requests** open for 315 seconds, received two successful responses and dispatched nothing new while paused. These were delayed test responses. No external service guarantees this duration.
- The 53-second demo shows the actual main and monitor windows captured from a 0.4.0 candidate before the long-timeout transport fix. Re-encoding shortened waits. The example does not contain a quota reading, command history or private project data.

See [Windows setup](INSTALL.md), [call evidence](media/codex-receipts.json), [the local-model run](media/local-receipts.json) and [the mixed review](media/mixed-receipts.json). The demo uses captured Windows frames and shorter waits. Its two visible surfaces are the workspace and monitor. The CLI's internal session and login material are excluded.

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

The first three rows cover the 0.4.0 native Windows examples. Older rows are retained for comparison. Token counts are provider-reported and do not represent charges.

| Path | Roles and result | Input / output tokens reported |
| --- | --- | --- |
| v0.4.0 Codex ↔ Qwen2.5 1.5B | 6 subscription calls, 2 local, question, answer, negotiation and 2 approved files | 81,683 / 743 |
| v0.4.0 local → subscription | 2 local calls, 1 independent ChatGPT review, exact file and private report | 14,251 / 388 |
| v0.4.0 local only | 3 local calls, exact file and private report | 1,209 / 246 |
| v0.3.0 installed EXE, ChatGPT | 4 subscription calls, two simultaneous specialists and two verified files | 54,070 / 465 |
| v0.3.0 installed EXE, Qwen2.5 1.5B → ChatGPT | 2 local calls, 1 subscription review, approved text and report verified | 14,225 / 292 |
| v0.3.0 installed EXE, Ollama 0.40.24 | 3 Qwen2.5 1.5B calls, no external model call, approved text and report verified | 1,213 / 246 |
| v0.2.0 installed EXE with bundled runtime, ChatGPT | 4 calls, independent parallel work and verified approval | 54,016 / 425 |
| Codex CLI via ChatGPT, engine | Leader → two parallel authors → reviewer, 2 files approved | 53,872 / 382 |
| Codex CLI via ChatGPT, Windows UI with installed Node.js | 4 successful calls, pending diff approved, both files verified byte-for-byte | 53,890 / 406 |
| Ollama 0.40.24, Qwen2.5 1.5B, engine | 3 local calls with schema-constrained output, one verified file | 1,278 / 201 |
| Ollama, native WebView2 and bundled worker | 3 local calls, monitor denied approval, workspace accepted, file matched | 1,312 / 221 |
| Qwen2.5 1.5B → Codex CLI | 2 local calls, 1 subscription review, 0 paid API calls, exact content verified | 14,327 / 270 |

The historical 0.3.0 example had 11.811 seconds of measured overlap. The repository media now follows the current release.

### A real rejection

In the first mixed-provider run, the small local model included a final period in `greeting.txt`. The reviewer detected it. Twice the revising model claimed to have removed it while returning the original text. The reviewer rejected all three versions. The engine stopped after seven calls and left the project untouched. A regression test now requires the actual contents of specifically requested files to change before the next review. A follow-up run placed the required literal on a separate line in the goal and verified the exact approved text on disk.

The small model also repeated placeholder descriptions from the first protocol. Prompts now describe fields instead of providing copyable example answers. The engine rejects known placeholders. Neither safeguard makes model review infallible. Check the diff.

## Reproduction

Run these commands from the repository root after `npm ci`. Ordinary tests require no model credentials.

```powershell
npm run check
npm test
npm run smoke
npm run verify:monitor
npm run verify:workflow
npm run verify:restart
npm run verify:soak -- 12
npm run dist
npm run verify:install
npm run verify:install -- --user-location
node scripts/layout.mjs
```

For a wall-clock test, use `npm run verify:soak -- 100 --slow`. The first round holds two simultaneous requests open for 315 seconds each while the scheduler is paused. One withholds all response headers. The other sends headers immediately and withholds the body. It then checks both receipts, resumes and completes the remaining rounds. A loopback test service supplies every response. To exercise the packaged worker, set `$env:OMNI_VERIFY_DIR = (Resolve-Path 'release/win-x64').Path` after building it. Clear this variable before testing a separate installation.

For the optional upgrade test, download the [0.3.1 installer](https://github.com/Halotte7/OmniTeam/releases/download/v0.3.1/OmniTeam-0.3.1-Setup-x64.exe) to `release/v0.3.1/` and run `npm run verify:install -- --user-location --upgrade-0.3.1`. For the previous baseline, download the [0.3.0 installer](https://github.com/Halotte7/OmniTeam/releases/download/v0.3.0/OmniTeam-0.3.0-Setup-x64.exe) into `release/v0.3.0/` and run `npm run verify:install -- --user-location --upgrade-0.3.0`. To test [0.2.0](https://github.com/Halotte7/OmniTeam/releases/download/v0.2.0/OmniTeam-0.2.0-Setup-x64.exe), use `release/v0.2.0/` and `--upgrade-0.2.0`. Each test checks the original SHA-256 before using it. It uses disposable installers, application data and a loopback fixture. It leaves the actual application profile alone.

The automated suite exercises route scoring and cooldown, hard limits, concurrent reservations, local-only restrictions, HTTP request/response contracts, child cancellation, DAG validation, simultaneous drafts, conflicting files, reviewer rejection, failed revisions, approval, path safety, real Git worktrees and crash recovery. The smoke fixture binds a free loopback port for the test only. It checks both windows, key storage, selection, role and memory persistence, controls, monitor access restrictions, restart and approval.

A real Ollama installation can be tested separately on the standard port. These tests use disposable projects.

```powershell
npm run local -- qwen2.5:1.5b
npm run local:win -- qwen2.5:1.5b
npm run verify:mixed -- qwen2.5:1.5b --local-only
```

The two `verify:mixed` modes use the installed native application, an empty test project and a local model. To use a nonstandard loopback port, set `OMNI_OLLAMA_PORT` for these tests. They save example screenshots and a limited receipt under `.cache/`. Add `--extended` to either mode to select and verify the ten-minute timeout.

**The following optional commands consume your own subscription usage.** Run them only if you intend to send the built-in example to the official Codex CLI. Use a dedicated development account. The recording script replaces the screenshots under `docs/media`. Native checks require the matching release installed in the default per-user directory or the location selected by `OMNI_VERIFY_DIR`.

```powershell
npm run live -- --confirm-subscription
npm run local -- qwen2.5:1.5b --codex-review --confirm-subscription
npm run verify:codex -- --release --quota --probe --confirm-subscription
npm run verify:mixed -- qwen2.5:1.5b --confirm-subscription
node scripts/record.mjs --confirm-subscription --local=qwen2.5:1.5b
```

The example selects a Codex Designer and an Ollama Analyst. It starts with an eight-call cap. Add `--allow-4-more` only to authorize the test harness to select four additional calls in the confirmation dialog if the initial allowance runs out. Every call may consume usage. The application itself never increases the limit on its own.

To edit the captured example, set `FFMPEG` to your local FFmpeg executable and run `node scripts/video.mjs` with the printed capture directory. The capture program records only the two test surfaces.

## What remains unverified

- No paid HTTP account or Claude Code, Kimi Code or Zcode subscription was used. CLI argument/response contracts and HTTP fixtures cannot guarantee every model, account tier or region. The official Claude Code 2.1.353 executable accepted the restricted flags and refused a request in a blank, unauthenticated profile.
- Windows denied CLI initialization and temporary writes from one restricted development directory, even though login status reported ChatGPT. The same runtime worked under the standard user installation location. A setup test started from the restricted development tree also failed and rolled back. Standard user staging passed. Other devices can enforce different policies. No security settings or credential files were changed to resolve this.
- The alternate login directory was tested for initialization, isolation and refusal of directory links. A fresh interactive OAuth sign-in still needs a user to complete the official browser flow.
- Code signing, SmartScreen reputation, upgrades across Windows versions, non-Windows packaging and prolonged unattended operation were not verified. Quota availability depends on the official CLI and account. Actual API charges can only be displayed when the provider reports them.

## 0.4.0 实测摘要

原生桌面版录屏使用公开的社区图书馆示例。负责人分派两项工作，Codex 中的 Designer 向本地 Qwen 的 Analyst 提问，接收答复并完成欢迎语。两位成员给出了不同的欢迎语，负责人协调后交由 Reviewer 校对。整个示例有 10 条交接记录、6 次订阅调用、2 次本地调用，两个请求并行了 33.527 秒。批准前目标目录为空，批准后两份文件与提案一致。独立审核是另一组实测，使用最终构建，由 Qwen 规划和起草，Codex 单独复核。

安装版直接识别现有 ChatGPT 登录，额度查询与订阅试运行通过。92 项自动化测试全部通过。三次终止隔离工作进程后都没有自动重发。两次经确认的续跑复用了先前成果。旧版升级覆盖 0.2.0、0.3.0 和 0.3.1，均保留项目记忆与待审批改动。压力测试使用本机测试服务，100 轮共 4,000 次调用，核对了 4,600 条交接记录和 800 份文件。两条慢请求分别等待响应头和正文 315 秒，暂停期间没有派发新任务。付费 API 仅做接口契约测试。演示录屏取自修复长请求超时前的候选版，最终构建复测了纯本地与独立审核两种团队。

## 旧版实测摘要

0.3.1 已从默认安装目录使用真实 ChatGPT 登录查询额度，并完成一次订阅验证。空账户、登录目录缺失、同名文件占位和找不到 CLI 共 4 种状态均已验证，覆盖 12 个视图。0.2.0、0.3.0 两条升级路径都保留待审批任务。Kimi Code 与 ZCode 的命令和用量解析使用本地测试服务验证，真实套餐尚未验证。下述多角色实测来自 0.3.0。

Windows 当前用户安装版直接启动内置运行时，已完成真实 ChatGPT 订阅试运行、额度查询、三角色计算任务和四角色并行文件交付。两位成员的请求重叠 11.811 秒。混合团队与全本地团队独立验收通过。已核对开始菜单与桌面快捷方式、最小化后的再次启动、旧版审批保留和两份旧稿。受保护目录的权限限制仍可能阻止程序执行。其他厂商的付费账号和独立账号的首次浏览器登录尚未实测。
