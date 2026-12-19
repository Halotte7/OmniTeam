# Security and data boundaries

OmniTeam is a desktop preview for a trusted local account. Use a disposable project first. Keep regular backups. Only connect executables, models, system proxies and endpoints you trust.

## Reporting

Please report issues privately using GitHub's security reporting option when available. Otherwise open a minimal issue requesting a private contact channel. Leave credentials, project contents, tokens, account identifiers, screenshots of personal data and detailed attack material out of public issues.

## What leaves the device

- Each authorized connection may receive the goal, role instructions, selected file paths and contents, enabled project memory and relevant team messages. Fallback routes can cross providers within this list. Check the recipients before confirming each run.
- The local-only switch excludes external API and subscription profiles at dispatch. Ollama is contacted on loopback. Remote tags and remote metadata are rejected before sending the prompt. Use a trusted daemon with cloud features disabled for sensitive work.
- Official CLIs manage their own identity, telemetry and retention. OmniTeam checks login status through supported commands where available. Older Kimi Code builds and Zcode use prompt arguments visible to local process monitors. Their login type and extra charges require user confirmation. Test them only with non-sensitive content and a clean configuration.
- A vendor may process a request after local cancellation. A price-based reservation is an estimate. Set vendor-side limits and disable paid overages if needed.

## What stays on disk

On Windows the service stores API keys as [DPAPI](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.protecteddata) blobs scoped to the current user. The UI can see which profiles have a saved key. Editing a connection to use another endpoint or executable requires entering a new key. The experimental Electron host requires an available OS credential store.

**Project text, goal history, approved memory, model replies, diffs and Git snapshots are ordinary local files and SQLite data.** They are not encrypted by OmniTeam. Protect your account and device. Removing a task discards its history and private workspace, while delivered files, backups, vendor logs and CLI caches have separate lifecycles. Uninstalling preserves user data.

## Operational limits

- Only selected UTF-8 text can be replaced. File checks reject links, hard links, hidden paths, common secrets and unsafe Windows names. Secret detection is heuristic. Review material yourself before sharing.
- The engine treats model output as proposals. It never runs generated code, grants arbitrary shell access or requests deletion of project files. Overwrites and proposed code always require approval. New low-risk text can be delivered after review only if you enable auto mode. Filenames such as agent instructions, build lists and dependency lists are excluded.
- The monitor can control dispatch and windows. It cannot approve proposals, read full change sets, edit model settings or manage projects. The release build has no built-in debugging port.
- Draft isolation and CLI tool restrictions reduce exposure. They do not provide a security boundary against malicious binaries, user-installed extensions, compromised daemons, local processes racing filesystem operations or hostile administrators. Do not open an untrusted application or system directory as a project.
- The preview is unsigned. Verify published SHA-256 hashes before use. Build from reviewed sources if publisher identity is material.

## 中文摘要

本应用依赖可信的 Windows 账户、CLI、模型和本地守护进程。密钥由当前用户的系统密钥保护机制加密。任务历史、选中文件快照、项目记忆及模型返回内容以普通本地数据保存。务必核对每轮授权的接收方。不共享敏感材料，不在不可信的项目或 CLI 配置下使用全自主模式。发现问题时请通过私密渠道报告，公开讨论中请勿附带密钥、项目正文或个人信息。
