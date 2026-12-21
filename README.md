# OmniTeam

**Your AI Workforce. One Team, Multiple Minds.**

[简体中文](README.zh-CN.md) · [Windows downloads](https://github.com/Halotte7/OmniTeam/releases) · [Model selection walkthrough](docs/media/api-routing.mp4) · [Codex walkthrough](docs/media/quick-start.mp4) · [Multi-agent demo](docs/media/OmniTeam-demo.mp4) · [Setup](docs/INSTALL.md) · [How it works](docs/ARCHITECTURE.md)

OmniTeam is a Windows desktop workspace for giving a team of AI agents a shared goal. Pick the files they can read, select the providers you trust, and give the team a call limit. A leader assigns tasks, specialists exchange work, and a reviewer checks the combined proposal. You see the proposed diff before anything reaches your project.

![OmniTeam task composer with DeepSeek Flash and Pro sharing one optional API budget](docs/media/api-dual.png)

## First run

1. Install the [Windows x64 build](https://github.com/Halotte7/OmniTeam/releases/download/v0.8.0/OmniTeam-0.8.0-Setup-x64.exe) in the default per-user directory or extract the complete [portable ZIP](https://github.com/Halotte7/OmniTeam/releases/download/v0.8.0/OmniTeam-0.8.0-Windows-x64.zip). Check the SHA-256 digest. The preview binaries are unsigned. Open `OmniTeam.exe`. Windows needs the [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. **ChatGPT subscription.** If [Codex CLI](https://developers.openai.com/codex/auth/) is signed in, type a goal in an empty workspace. With only Codex selected and no shared material, choose **启动团队** to start. This consumes subscription usage. There are no API rates to enter. The UI is in Simplified Chinese.
3. **API or local.** Open **模型连接 → 添加模型**. Search for `DeepSeek`, `通义千问` or `4o mini`, confirm the destination, select one or more models from that provider and enter the key once. Known rates and tiers fill in separately. Enter a positive USD limit under the task before confirming any API run. For Ollama, choose **本地** to discover installed models.
4. Open **共享文件** or **半自主** to adjust inputs and permissions below the goal. Shared content, multiple recipients and API calls require inline review. Use **悬浮挂件** to follow handoffs and **文件变更** to review the actual diff.

**Double-click to start.** The app includes its own runtime. Install the official Codex CLI separately. If ChatGPT is already signed in, OmniTeam detects it on startup. In **模型连接**, choose **试运行** for a real, opt-in verification that consumes subscription usage. **查询额度** requests a time-limited usage snapshot through the [official app server](https://developers.openai.com/codex/app-server/). If Windows blocks the CLI's data directory, try the standard installation first. The optional independent sign-in uses its own application directory. See [troubleshooting](docs/INSTALL.md#troubleshooting).

## Start, follow and finish a task

| Goal | Action |
| --- | --- |
| Create a task | Press `Ctrl + N`, enter a goal and press `Ctrl + Enter`. When **核对并启动** appears, review shared content and permissions in place. |
| Follow the team | Watch planning, execution, review and delivery. Select a team member to filter handoffs. **任务分工** shows dependencies and receipts. |
| Find a previous answer | Use `Ctrl + K` to search this project's goals and results. Filter by status, preview with the eye button, or use the arrow keys and Enter. |
| Review files | **待办任务** collects approvals and checkpoints across projects. Inspect each diff before approving guided writes. You can go back before confirming a rejection. |
| Use the result | Copy the original answer or a code block, save a UTF-8 text file, or use **继续协作** to draft a read-only follow-up. |

![Search results with an answer preview in the task list](docs/media/quick-preview.png)

[Live handoff](docs/media/quick-handoff.png) · [Subscription result](docs/media/quick-result.png) · [Usage receipts](docs/media/quick-receipts.json)

## One key, several models

1. Open **模型连接 → 添加模型 → API**. Select Flash and Pro, then save both. If you already have Flash, use **同密钥添加型号** on that row to add Pro without retyping the key. The old Flash ID is recognized as the same model.
2. Choose **用这组模型** to take the group into your draft. The model menu also supports a custom subset or **只用它** for one model. Use **按角色指定** for a one-run binding. Unbound roles can switch models between steps. A bound role never falls back to another model.
3. Enter **本轮 API 预算** under the goal. For example, `0.05` sets one shared USD limit for this run. Empty or zero blocks API dispatch. Subscriptions and local calls stay separate. The confirmation view previews the first route and its reservation. Actual charges depend on the provider.

[Select multiple models](docs/media/api-multiple.png) · [Assign by role](docs/media/api-roles.png) · [Review the first route](docs/media/api-review.png) · [Windows walkthrough with synthetic keys](docs/media/api-routing.mp4)

## Models and rates

[Automatic pricing](docs/media/model-pricing.png) · [Sources and limits](docs/PRICING.md) · [Decimal entry](docs/media/model-decimal.png)

The bundled catalog includes 71 model IDs across eight vendors, including compatibility aliases. Optional public lookups fill gaps. You can save unpriced connections for later. They remain ineligible for tasks until priced. Custom rates accept values such as `0.035`. Existing rates are preserved until you apply and save a change.

## What happens after you give the team a goal?

Try this goal with automatic team selection.

> A meter reads 1,875 Wh. The old summary says 1,875 kWh. At 1.20 per kWh, calculate the bill before rounding. Show energy to two decimal places. Write a notice of at most 100 characters to `meter.txt`.

Look for **1.88 kWh** and **2.25**. The team can finish without asking questions if the evidence is clear.

| Question | What you can see or control |
| --- | --- |
| Who decides whom to ask? | A worker can ask an eligible colleague, follow up, or consult a third specialist. The lead can do the same during revision. By default each task and each revision allows up to three questions. **自动组队** sets 0–4. One round needs two extra calls within the existing limit. |
| What if a reply is missing? | Exact echoes fail validation. If an optional consultation cannot return a usable answer, the requester can reassess or ask someone else. A system notice marks the gap. The reviewer receives the evidence and any missing checks. |
| What leaves the project? | **智能匹配** keeps the project brief and active automatic rules. It ranks up to six other notes by the goal, selected filenames and project aliases such as `PV = 光伏`. Inspect the matches or change the selection before confirming. The matching step runs locally. |
| How do I follow the discussion? | The floating monitor shows actual participants and the latest direction of transfer. **交接** traces the team, one task or its review. **消息** filters by member. Open an item in the main window to find the previous question or inspect its model receipt. |
| Can I finish tomorrow? | Press **暂存** and wait for **已暂存**. The scheduler stops dispatching and collects in-flight responses. Reopen **待办任务**, select the project task and verify the saved scope. **确认续跑** sends only unfinished work. Recovered writes always require approval. |

[Memory matches](docs/media/recall.png) · [Floating monitor](docs/media/relay.png) · [Handoffs](docs/media/handoffs.png) · [Next-day recovery](docs/media/resume.png) · [Verification](docs/VALIDATION.md)

<details>
<summary>Watch the monitor follow two rounds of questions and a review (19 seconds)</summary>

![A local Qwen draft is returned for revision. The lead consults a researcher and an analyst, then submits the revision.](docs/media/handoff.gif)

[Read all ten messages and nine receipts](docs/media/autonomy-receipts.json) · [Compare the goal-only run](docs/media/goal-only-receipts.json) · [Model switch](docs/media/reviewed-team-receipts.json) · [Mixed team given just a goal](docs/media/direct-team-receipts.json)

</details>

## Drafts and navigation

- Draft the next task or preview an older answer while the team works. **返回当前任务** brings you back to progress. Start the next task explicitly when ready.
- The window holds a current and a previous draft per project. If you click New by mistake, restore the previous draft from the empty editor. Reopening a draft resets the API budget to zero and file permissions to guided mode.
- Closing the app discards unsent drafts. For a running task you want to resume later, use **暂存**.
- Use the sidebar to change themes. Press `Ctrl + B` outside a text field to fold the sidebar. Narrow layouts use a menu in the upper left.

Earlier runs · [Workspace](docs/media/workspace.png) · [Assignments](docs/media/plan.png) · [Monitor](docs/media/monitor.png) · [Approval](docs/media/approval.png) · [Recorded receipts](docs/media/codex-receipts.json)

## How the team works

- The leader builds a validated task graph. Independent work runs in parallel. Downstream workers receive the upstream reports and drafts. Different proposals for a path go to arbitration. The reviewer can require up to two revisions. The permission dialog flags supported Chinese whole-file character limits. With local corrections the combined maximum is three revisions, within the original call and spending limits.
- All roles use separate calls. For independent cross-provider review, **跨服务商独立审核** reserves a known operator group for the reviewer. Codex and OpenAI share a group, all local Ollama models share another, and OpenRouter and custom gateways are excluded. One explicitly named question and answer remains available in the advanced settings.
- Seven built-in roles, editable duties, custom roles and optional model pins. Routing scores L1–L3 capability, speed, reliability, price and cooldown. The timeline matches dispatches with returned receipts and flags missing data.
- Drag, zoom or collapse the always-on-top monitor. The eye icon hides task and message text. Pause prevents new calls. Stop cancels pending requests and prevents delivery. A dispatched request can still consume allowance.
- Selected UTF-8 files, switchable project memory, local SQLite history and private Git worktrees. No commands from model output run on the host. Automatic delivery is limited to a narrow set of newly created plain text documents. Overwrites, code and configuration still need approval.
- A local call limit and an estimated API budget. Token counts use provider receipts. Missing costs and subscription balances stay **unknown**. The provider's bill is authoritative.

| Connection | Supported path | Validation |
| --- | --- | --- |
| Codex CLI | Official ChatGPT login and ephemeral, read-only `codex exec` | Installed native EXE, bundled runtime, login, quota read, parallel delivery and approval |
| Ollama | Loopback daemon, local models, JSON schemas | Live Qwen2.5 1.5B desktop run and a mixed Ollama → Codex run |
| OpenAI, DeepSeek, GLM, Kimi, MiniMax, Qwen, Claude, Gemini, OpenRouter | Provider-specific HTTP adapters, plus custom HTTPS Chat Completions | Live OpenRouter and Models.dev price lookups. Account listing and inference use contract tests. No paid keys used |
| Kimi Code and Zcode | Experimental CLI adapters, explicit account and extension confirmation | Kimi Code 2.9.1 and ZCode CLI 0.18.0 sent tool-free requests to a local test endpoint. Subscription accounts unverified |
| Claude Code | Official plan login and restricted `claude -p`, or a separate API-key profile | Verified CLI flags and no-login rejection. Paid plan and API calls are untested |

Read the [verification notes](docs/VALIDATION.md) for successful runs, rejected proposals and limitations. Each review is a separate call. With the default routing, roles may use the same model. The optional boundary separates connection operators and cannot establish who trained a model.

## Build and test

On Windows x64, install Node.js 24, Git, the WebView2 Runtime and the .NET Framework 4.x C# compiler. Use the repository root.

```powershell
npm ci
npm test
npm start
```

`npm run smoke` builds the Windows test app and exercises both windows against a disposable service fixture. Use `npm run verify:experience` covers creation, search, previews and delivery. `npm run verify:connections` and `npm run verify:quick-start` to check pricing, drafts and direct dispatch. After that, `npm run verify:monitor`, `npm run verify:workflow`, `npm run verify:continuity`, `npm run verify:restart` and `npm run verify:soak` check the monitor, memory, recovery and full call limits without credentials. `npm run dist` creates the installer, ZIP and checksums in `release/`. The first Windows build downloads checksum-pinned Node.js and WebView2 SDK archives. `npm run verify:codex -- --release --quota --probe --confirm-subscription` runs a live check against the matching installed EXE. It consumes subscription usage. An experimental Electron host is available from source on other operating systems.

[Installation and providers](docs/INSTALL.md) · [Architecture](docs/ARCHITECTURE.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

**OmniTeam — One Human. One Team. Multiple Minds.**
