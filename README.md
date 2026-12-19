# OmniTeam

**Your AI Workforce. One Team, Multiple Minds.**

[简体中文](README.zh-CN.md) · [Windows downloads](https://github.com/Halotte7/OmniTeam/releases) · [32-second demo](docs/media/OmniTeam-demo.mp4) · [Setup](docs/INSTALL.md) · [How it works](docs/ARCHITECTURE.md)

OmniTeam is a Windows desktop workspace for giving a team of AI agents a shared goal. Pick the files they can read, select the providers you trust, and give the team a call limit. A leader assigns tasks, specialists exchange work, and a reviewer checks the combined proposal. You see the proposed diff before anything reaches your project.

![A real Codex run with a leader, two parallel specialists and an independent review](docs/media/team.png)

## First run

1. Download the **x64 installer** or extract the entire **portable ZIP** from [Releases](https://github.com/Halotte7/OmniTeam/releases). Check the SHA-256 digest. The preview binaries are unsigned. Open `OmniTeam.exe`. Windows needs the [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
2. In **模型连接** (Connections), use a signed-in [Codex CLI](https://developers.openai.com/codex/auth/), select an installed Ollama model, or enter your own API key and current prices. The interface is in Simplified Chinese. Paid API routing starts disabled.
3. Choose **新建项目** (New project) in the project menu. Try **并行创作** (Parallel writing) in an empty project. Check the recipients, files and budget in the confirmation dialog.
4. Open **悬浮挂件** (Monitor) to follow the handoffs. Inspect **文件变更** (Changes), then accept or reject the proposal. For a read-only report, turn off file proposals before starting.

If the packaged runtime cannot initialize Codex, check `codex login status` in a regular terminal. The optional `OmniTeam-Node.cmd` launcher uses an existing Node.js 24+ installation with the same UI and data. See [troubleshooting](docs/INSTALL.md#troubleshooting).

## What works in v0.1

- A validated task graph, parallel execution, dependency handoffs, one direct question per job, conflict arbitration and up to two revision rounds. Multiple roles can share a model or use different providers.
- Seven built-in roles, editable duties, custom roles and optional model pins. Routing scores L1–L3 capability, speed, reliability, price and cooldown. Every attempt has a recorded route and receipt.
- A separate draggable, zoomable, always-on-top monitor with pause, resume and stop. Pausing blocks new calls. Already dispatched requests can still incur usage.
- Selected UTF-8 files, opt-in project memory, local SQLite history and private Git worktrees. No commands from model output run on the host. Automatic delivery is limited to a narrow set of newly created plain text documents. Overwrites, code and configuration still need approval.
- A local call limit and an estimated API budget. Token counts use provider receipts. Missing costs and subscription balances stay **unknown**. The provider's bill is authoritative.

| Connection | Supported path | Validation |
| --- | --- | --- |
| Codex CLI | Official ChatGPT login and ephemeral, read-only `codex exec` | Live desktop run using the installed Node.js launcher |
| Ollama | Loopback daemon, local models, JSON schemas | Live Qwen2.5 1.5B desktop run and a mixed Ollama → Codex run |
| OpenAI, DeepSeek, GLM, Kimi, MiniMax, Qwen, Claude, Gemini | Provider-specific HTTP adapters, plus custom HTTPS Chat Completions | Local contract tests. No paid keys used for validation |
| Kimi Code and Zcode | Experimental CLI adapters, explicit account and extension confirmation | Argument and response tests. Verify installed CLI and entitlement |
| Claude Code | Official plan login and restricted `claude -p`, or a separate API-key profile | Verified CLI flags and no-login rejection. Paid plan and API calls are untested |

Read the [verification notes](docs/VALIDATION.md) for successful runs, rejected proposals and limitations. A reviewer is a separate model call. It may use the same underlying model unless you pin a different one.

## Build and test

On Windows x64, install Node.js 24, Git, the WebView2 Runtime and the .NET Framework 4.x C# compiler. Use the repository root.

```powershell
npm ci
npm test
npm start
```

`npm run smoke` exercises both windows against a disposable service fixture. `npm run dist` creates the installer, ZIP and checksums in `release/`. The first Windows build downloads checksum-pinned Node.js and WebView2 SDK archives. An experimental Electron host is available from source on other operating systems.

[Installation and providers](docs/INSTALL.md) · [Architecture](docs/ARCHITECTURE.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [MIT license](LICENSE)

**OmniTeam — One Human. One Team. Multiple Minds.**
