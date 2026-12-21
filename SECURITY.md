# Security and data boundaries

OmniTeam is a desktop preview for a trusted local account. Use a disposable project first. Keep regular backups. Only connect executables, models, system proxies and endpoints you trust.

## Reporting

Please report issues privately using GitHub's security reporting option when available. Otherwise open a minimal issue requesting a private contact channel. Leave credentials, project contents, tokens, account identifiers, screenshots of personal data and detailed attack material out of public issues.

## What leaves the device

- A single eligible subscription or local model may start immediately when **启动团队** is pressed. The service verifies that no files, retrieved notes, previous delivery, API budget or automatic write permission is included. **核对并启动** opens an inline review. An ordinary subscription call can consume quota.
- The model editor can fetch a public catalog from Models.dev or OpenRouter when a price is missing. These requests reveal network metadata such as the client IP. They carry no account key, model query, prompt or project material. The automatic lookup switch is stored locally. **读取账号模型** is a separate authenticated request to the selected vendor or the exact configured HTTPS service. Redirection is disabled. See [lookup boundaries](docs/PRICING.md).
- The workspace previews the selected files and enabled memory locally. Eligible teammates can consult one another within the approved roster and call cap. A question can include previous answers and task evidence. The reviewer is excluded from the autonomous drafting roster. Dispatch is blocked if the goal, project, shared files, memory or referenced text no longer match that preview. Team replies are produced after dispatch and can pass between authorized models.
- Each authorized connection may receive the goal, role instructions, selected file paths and contents, enabled project memory and relevant team messages. Fallback routes can cross providers within this list. Check the recipients before starting.
- The local-only switch excludes external API and subscription profiles at dispatch. Ollama is contacted on loopback. Remote tags and remote metadata are rejected before sending the prompt. Use a trusted daemon with cloud features disabled for sensitive work.
- Official CLIs manage their own identity, telemetry and retention. OmniTeam checks login status through supported commands where available. Older Kimi Code builds and Zcode use prompt arguments visible to local process monitors. Their login type and extra charges require user confirmation. Test them only with non-sensitive content and a clean configuration.
- A vendor may process a request after local cancellation. A price-based reservation is an estimate. Set vendor-side limits and disable paid overages if needed.

A follow-up can include an explicitly previewable excerpt of a prior delivery, up to 5,000 characters. That excerpt is part of the new run. The native Codex execution check sends only its fixed verification prompt from an empty working directory. The optional rate-limit check requests only the official Codex usage windows. Its results stay in memory for up to ten minutes.

## What stays on disk

On Windows the service stores API keys as [DPAPI](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.protecteddata) blobs scoped to the current user. The UI can see which profiles have a saved key. Editing a connection to use another endpoint or executable requires entering a new key. The experimental Electron host requires an available OS credential store. An explicit reuse action copies the encrypted blob only to a new matching provider and endpoint. Removing one copy leaves the other encrypted copy in place.

**Project text, goal history, approved memory, model replies, diffs and Git snapshots are ordinary local files and SQLite data.** They are not encrypted by OmniTeam. Protect your account and device. Removing a task discards its history and private workspace, while delivered files, backups, vendor logs and CLI caches have separate lifecycles. Uninstalling preserves user data.

Exported reports are ordinary UTF-8 text files in the application data folder under `reports`. By default they include role labels, timing, routing tiers, token and cost data, and delivery counts. Optional sections may reveal project content. The scanner can miss sensitive data. Review the preview and manage exported files separately. Deleting the original run does not remove exported copies.

The independent Codex sign-in uses a private `.codex-cli` directory under the application's data folder. The official CLI controls storage there. Treat the directory as sensitive and exclude it from shared projects, public archives and support reports. Switching back to the default login leaves that separate profile intact. To sign it out, use the official CLI's logout command with that exact scope and the same OS user. Signing out of the default account can affect other Codex clients.

Validated steps of a stopped, failed or interrupted run can include draft file contents. These records live in the same local database as the task history. Only the main window can request a recovery preview. A recovered task may send the original context and accepted work to the previously authorized providers again. Review local CLI identities and account usage before confirming. Previously issued requests can still consume allowance. File changes after recovery always require approval. The call count can grow only after the previous allowance is exhausted and the user approves the exact increase. The maximum is 40 total and the original API budget remains in force.

Automatic matching runs locally against the current project. It excludes archived and manual-only notes, even as sources of aliases. Check the resulting list before dispatch. Explicit manual sharing can include on-demand entries. Saved runs retain their original selection and content checks.

Adopting a review suggestion into project memory is optional. The selection defaults to manual sharing. Excluding or archiving a note affects future prompts. Existing tasks and exported copies may still contain related material. The monitor's privacy button hides message text and the goal, while role names, model names and usage remain visible.

## Operational limits

- Only selected UTF-8 text can be replaced. File checks reject links, hard links, hidden paths, common secrets and unsafe Windows names. Secret detection is heuristic. Review material yourself before sharing.
- The engine treats model output as proposals. It never runs generated code, grants arbitrary shell access or requests deletion of project files. Overwrites and proposed code always require approval. New low-risk text can be delivered after review only if you enable auto mode. Filenames such as agent instructions, build lists and dependency lists are excluded.
- A parked or interrupted run can retain validated draft text in its private SQLite journal. Closing an app does not revoke data received by a provider. Reopening a task never confirms a dispatch or a write. An interrupted call may still incur usage.
- The monitor can control dispatch and windows. It cannot approve proposals, read full change sets, edit model settings or manage projects. The release build has no built-in debugging port.
- Draft isolation and CLI tool restrictions reduce exposure. They do not provide a security boundary against malicious binaries, user-installed extensions, compromised daemons, local processes racing filesystem operations or hostile administrators. Do not open an untrusted application or system directory as a project.
- The preview is unsigned. Verify published SHA-256 hashes before use. Build from reviewed sources if publisher identity is material.

## 中文摘要

本应用依赖可信的 Windows 账户、CLI、模型和本地守护进程。密钥由当前用户的系统密钥保护机制加密。任务历史、选中文件快照、项目记忆及模型返回内容以普通本地数据保存。务必核对每轮授权的接收方。不共享敏感材料，不在不可信的项目或 CLI 配置下使用全自主模式。发现问题时请通过私密渠道报告，公开讨论中请勿附带密钥、项目正文或个人信息。

价格目录查询只发送获取公开目录的请求，开关会保存在本机。读取账号模型需要单独点击，会使用该厂商的密钥。快捷启动可能消耗订阅额度。新建任务时请查看按钮下方的权限和选中的模型。
