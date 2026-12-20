# OmniTeam

**Your AI Workforce. One Team, Multiple Minds.**

[简体中文](README.zh-CN.md) · [Windows downloads](https://github.com/Halotte7/OmniTeam/releases) · [Watch the demo](docs/media/OmniTeam-demo.mp4) · [Setup](docs/INSTALL.md) · [How it works](docs/ARCHITECTURE.md)

OmniTeam is a Windows desktop workspace for giving a team of AI agents a shared goal. Pick the files they can read, select the providers you trust, and give the team a call limit. A leader assigns tasks, specialists exchange work, and a reviewer checks the combined proposal. You see the proposed diff before anything reaches your project.

![A real Codex run with a leader, two parallel specialists and an independent review](docs/media/team.png)

## First run

1. Install the [Windows x64 build](https://github.com/Halotte7/OmniTeam/releases/download/v0.4.0/OmniTeam-0.4.0-Setup-x64.exe) in the default per-user directory or extract the complete [portable ZIP](https://github.com/Halotte7/OmniTeam/releases/download/v0.4.0/OmniTeam-0.4.0-Windows-x64.zip). Check the SHA-256 digest. The preview binaries are unsigned. Open `OmniTeam.exe`. Windows needs the [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. In **模型连接** (Connections), use a signed-in [Codex CLI](https://developers.openai.com/codex/auth/), select an installed Ollama model, or enter your own API key and current prices. The interface is in Simplified Chinese. Paid API routing starts disabled.
3. Choose **新建项目** (New project) in the project menu. Try **并行创作** (Parallel writing) in an empty project. Check the recipients, files and budget in the confirmation dialog.
4. Open **悬浮挂件** (Monitor) to follow the handoffs. Inspect **文件变更** (Changes), then accept or reject the proposal. For a read-only report, turn off file proposals before starting.

**Double-click to start.** The app includes its own runtime. Install the official Codex CLI separately. If ChatGPT is already signed in, OmniTeam detects it on startup. In **模型连接**, choose **试运行** for a real, opt-in verification that consumes subscription usage. **查询额度** requests a time-limited usage snapshot through the [official app server](https://developers.openai.com/codex/app-server/). If Windows blocks the CLI's data directory, try the standard installation first. The optional independent sign-in uses its own application directory. See [troubleshooting](docs/INSTALL.md#troubleshooting).

## Follow a team in 0.4

| What you want to check | Where to look |
| --- | --- |
| Who is working or waiting? | Switch the monitor between members and messages. Click a member to filter, then a message to locate the original. Select its model name for the receipt. The eye button hides the task and text. |
| Did the writer actually ask a colleague? | In **本轮团队 → 指定范围**, pick two or more workers, then **指定一次成员问答**. The first worker asks a question, the second answers, and the first receives the reply before drafting. Allow at least two extra calls. |
| Who is allowed to review? | **跨服务商独立审核** reserves one known provider group for review. It cannot write drafts or take over their retries. OpenAI and Codex share a group. All local Ollama connections share another. Custom gateways are excluded. |
| Which context will be sent? | Filter project memory by fact, decision, rule or term. Select individual entries per run. Saved review suggestions default to manual sharing. Expand the complete text before authorizing a task. |
| Can a stopped run continue? | **从断点继续** shows saved work and remaining calls when recovery is possible. Review the current inputs and saved proposals. A depleted allowance requires an explicit increase, up to 40 calls total. The dollar budget stays fixed. Nothing restarts automatically. Recovered writes require approval even in automatic mode. |

[Member settings](docs/media/consultation.png) · [Messages](docs/media/monitor-exchange.png) · [Project memory](docs/media/memory.png) · [Independent review](docs/media/mixed-exchange.png) · [Usage](docs/media/mixed-usage.png) · [Delivery](docs/media/mixed-delivery.png) · [Local report](docs/media/mixed-report.png)

## Working on the desktop

- Choose the specialists available for each run. Inspect dependencies, durations and receipts under **任务分工**. Select a task to isolate its handoffs.
- Press `Ctrl + K` to search goals and deliveries in this project. **继续协作** opens a new read-only task with a removable excerpt of the reviewed result. Files, project memory and API budgets start cleared.
- Switch between light and dark themes in the sidebar. Navigation collapses on narrow screens.

[Workspace](docs/media/workspace.png) · [Assignments](docs/media/plan.png) · [Monitor](docs/media/monitor.png) · [Approval](docs/media/approval.png) · [Recorded receipts](docs/media/codex-receipts.json)

## How the team works

- A validated task graph, parallel execution, dependency handoffs, one direct question per job, conflict arbitration and up to two revision rounds. Multiple roles can share a model or use different providers.
- Seven built-in roles, editable duties, custom roles and optional model pins. Routing scores L1–L3 capability, speed, reliability, price and cooldown. The timeline matches dispatches with returned receipts and flags missing data.
- A separate draggable, zoomable, always-on-top monitor with pause, resume and stop. Pausing blocks new calls. Already dispatched requests can still incur usage.
- Selected UTF-8 files, switchable project memory, local SQLite history and private Git worktrees. No commands from model output run on the host. Automatic delivery is limited to a narrow set of newly created plain text documents. Overwrites, code and configuration still need approval.
- A local call limit and an estimated API budget. Token counts use provider receipts. Missing costs and subscription balances stay **unknown**. The provider's bill is authoritative.

| Connection | Supported path | Validation |
| --- | --- | --- |
| Codex CLI | Official ChatGPT login and ephemeral, read-only `codex exec` | Installed native EXE, bundled runtime, login, quota read, parallel delivery and approval |
| Ollama | Loopback daemon, local models, JSON schemas | Live Qwen2.5 1.5B desktop run and a mixed Ollama → Codex run |
| OpenAI, DeepSeek, GLM, Kimi, MiniMax, Qwen, Claude, Gemini | Provider-specific HTTP adapters, plus custom HTTPS Chat Completions | Local contract tests. No paid keys used for validation |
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

`npm run smoke` builds the Windows test app and exercises both windows against a disposable service fixture. After that, `npm run verify:monitor`, `npm run verify:workflow`, `npm run verify:restart` and `npm run verify:soak` check the monitor, memory, recovery and full call limits without credentials. `npm run dist` creates the installer, ZIP and checksums in `release/`. The first Windows build downloads checksum-pinned Node.js and WebView2 SDK archives. `npm run verify:codex -- --release --quota --probe --confirm-subscription` runs a live check against the matching installed EXE. It consumes subscription usage. An experimental Electron host is available from source on other operating systems.

[Installation and providers](docs/INSTALL.md) · [Architecture](docs/ARCHITECTURE.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

**OmniTeam — One Human. One Team. Multiple Minds.**
