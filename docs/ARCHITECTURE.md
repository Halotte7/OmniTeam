# Architecture · 架构

OmniTeam runs one active team per desktop process. The application is a local coordinator. No hosted broker, shared vendor account, public HTTP listener or additional database server is required.

```mermaid
flowchart LR
  user[Human] --> main[Workspace]
  user --> mon[Floating monitor]
  main <--> bridge[Validated desktop bridge]
  mon <--> bridge
  bridge <--> svc[Local service]
  svc --> db[(SQLite and encrypted key blobs)]
  svc --> engine[Run engine]
  engine --> route[Model router]
  route --> cli[Official CLI processes]
  route --> api[HTTPS adapters]
  route --> local[Loopback Ollama]
  engine --> ws[Private Git repository]
  ws --> review[Review and revision]
  review --> apply[Approval and file checks]
  apply --> project[User project]
```

## Why this stack

Windows uses a .NET Framework WinForms host, the installed WebView2 runtime, a bundled Node.js 24 worker and a local React interface. The two windows need separate sizes, visibility, zoom and permissions. A native host keeps those responsibilities small. TypeScript implements the scheduler, providers, persistence and UI. The other-platform Electron host reuses the same dispatcher and renderer.

- [Desktop.cs](../src/windows/Desktop.cs) creates local virtual hosts for the workspace and monitor, refuses other navigation, denies web permissions, downloads and popups, and handles native folder selection and current-user DPAPI. See [WebView2 security](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/security).
- [worker.ts](../src/desktop/worker.ts) exchanges JSON lines over private process pipes. A request sequence number pairs replies with requests. The monitor receives a reduced snapshot and only has window and scheduling actions. The optional external Node launcher reverses which process starts the other, using the same protocol.
- [service.ts](../src/desktop/service.ts) checks all operations, manages projects and invokes the engine. The renderer has no Node.js integration. Both windows receive invalidation events and request a fresh snapshot. No polling server runs in production.
- [store.ts](../src/core/store.ts) persists configuration, encrypted key blobs and runs in SQLite WAL mode. Each scheduling event saves the run and model statistics in one transaction. Previous active runs become interrupted after a crash. Pending approvals stay pending. Paid requests are never replayed on startup.

The production Windows host shares one workspace per user session. A second launch signals an existing window using a named event. It does not pass arguments or files. A running team triggers a stop, minimize or cancel prompt on user close. The test host uses a separate generated profile and a separate instance identifier.

## 从目标到交付

1. 选定项目、模型、目标、限额、共享文件和记忆。主窗口调用 `previewShared` 在本地展开所选文本和记忆。服务端校验输入、权限、可用性和本轮候选列表。引擎以项目 ID 和实际序列化上下文计算 SHA-256，派发前重新读取并比对摘要。任何不一致都会阻止启动。后续调用使用同一份已确认副本。「仅限本地」还在引擎内独立检查，任何外部候选都会导致拒绝。
2. 负责人返回一个有向无环图。调度器拒绝重复 ID、循环、缺失依赖、禁用角色和超出上限的计划。最多 6 个工作任务，最多 4 个同时运行。
3. 每次调用都是独立请求。收到上游的任务摘要与完整稿件后，后继成员才开始。成员可以提出一个定向问题，调度器调用目标成员，将真实回复再交给原成员完成草稿。程序只显示可交付消息和回执。
4. 文件名按不区分大小写分组。相同内容只保留一份。有分歧时，若预算允许，先向原作者征求折中意见，再由没有参与争议的架构师或负责人合并。仲裁只允许修改争议文件。
5. 审核员收到原始目标、共享上下文、所有报告和合并文件。若退回，负责人提交完整修订稿，最多两轮。要求改动的文件如缺失或内容未变，调度器在再次审核前拦截。审批通过只表示模型认可提案，不代表代码执行过或测试成功。
6. 生成私有 Git 快照。半自主模式等待主窗口批准。全自主只自动写入符合文本白名单的低风险新增文件。只读任务拒绝任何文件提案。审批页只返回路径和状态，写入前再次检查路径和原始内容。完成整批写入后逐个回读，核对成功才记录来源和时间。

代码入口见 [engine.ts](../src/core/engine.ts)、[protocol.ts](../src/core/protocol.ts)、[shapes.ts](../src/core/shapes.ts)。Ollama 还接收 JSON Schema，所有输出都要经过相同的数据验证。

## Codex execution and account data

[The Codex adapter](../src/providers/codex.ts) classifies the result of `codex login status` before each execution. Only confirmed ChatGPT authentication is eligible. Startup permission warnings can occur alongside a successful sign-in. The app blocks that connection, keeps other authorized candidates available and offers a separate sign-in. This scope sets `CODEX_HOME` to a fixed application directory, with link checks. Only the official CLI opens its own login material. The app never copies tokens or modifies permissions.

An explicit test sends a fixed text challenge through the same adapter and verifies the exact response. The [quota reader](../src/providers/limits.ts) uses the [official app server](https://developers.openai.com/codex/app-server/) over stdio. Its requests are restricted to initialization and reading rate limits. Only Codex usage percentages, window durations and reset timestamps reach the display. Results stay in memory and disappear at reset or after ten minutes. The monitor only gets snapshots associated with subscription receipts in the active task.

## Task continuity

The project index returns the stage, date and a short goal excerpt. Search checks goal and delivery text in the selected project and returns up to 100 matches. Follow-up requests carry the reviewed excerpt explicitly. The service checks the source ID, project, successful completion and exact text against SQLite before dispatch. The excerpt is stored with the new task. The prompt treats it as untrusted context. The monitor omits that field. Eligibility combines optional one-run specialist choices with role pins and model capabilities. The engine rejects an unavailable selection and keeps planning and review mandatory.

An assignment for this run pins the effective role in a copy of the roster. It cannot override an existing role lock, local-only mode, model eligibility or a budget cap. Follow-up and reuse start with the prior authorized connection IDs, falling back to models with receipts for older records. A newly created connection needs explicit selection.

## Team boundaries and live activity

- [team.ts](../src/core/team.ts) groups connections by the configured operator. A review reservation requires a known group for the reviewer and an eligible route outside that group for every other eligible role. It excludes custom gateways. Retries pass through the same filter. The reviewer cannot contribute a draft or answer a drafting question when reserved. This boundary describes the connection, not the origin of the weights.
- With full participation the plan must cover every selected worker. An optional consultation names two distinct selected workers and reserves two additional calls in the planning limit. On the asker's first planned job the engine requests a question, a reply and a draft informed by that reply. These replace the usual single draft. A normal worker may also initiate one question when needed. The engine rejects a second question on the same job.
- [activity.ts](../src/core/activity.ts) derives the roster from jobs, actual dispatches and receipts. It distinguishes answering another member's question from working on one's own assignment. Message events carry a typed exchange and the originating sequence number. A user can follow that number to a receipt. Missing receipts stay visible and old interrupted dispatches never appear as live work.
- The monitor receives the active run with a reduced set of fields. In concealed and collapsed modes the service removes the goal, tasks, summaries and event bodies before returning state. Role and connection names remain visible. The monitor can request a validated message location in the main window. File approval, report export and recovery require the main window.

## Project knowledge

[Memory edits](../src/core/memory.ts) carry a project ID and revision. A stale edit fails. The project stores the existing free-form note and up to 60 typed entries with optional source task, edit history marker, manual sharing and archive state. Reviewed suggestions need an explicit action and must match an existing, completed result in the current project. The memory picker, preview and engine share one selector. Unselected and archived content and source IDs stay out of the prompt. Changing the shared text invalidates the preview. The combined text is limited to 10,000 characters.

## Routing and accounting

[router.ts](../src/core/router.ts) first removes disabled, excluded, cooling, over-budget, incorrectly pinned and capability-incompatible profiles. L1, L2 and L3 express light, balanced and complex work. The initial goal uses a length and keyword heuristic. Each planned job carries its own level. Reviewer requests target at least L2, arbitration and revision target L3.

A score combines a smoothed success rate, a tier-distance penalty, an additional penalty for insufficient capability, a moving average of latency, the estimated cost and consecutive failures. Simple jobs penalize cost more heavily. A failed request raises the target by one level up to L3 and prefers a different authorized profile. If only a lower tier is eligible it can be selected, with the requested and actual tiers shown in the log. Two consecutive failures trigger a 60-second cooldown. A request gets at most three attempts. These heuristics are observable and tunable. They do not benchmark a model automatically.

A sequence number matches each route to its receipt even when calls finish out of order. Job start and completion timestamps include elapsed waiting time. A failed connection setup blocks that profile for the rest of the run. A new run checks availability again. Each provider request has a 4, 10 or 20 minute timeout. The native worker uses a dedicated [Undici dispatcher](https://github.com/nodejs/undici/blob/main/docs/docs/api/Client.md) for longer requests so its default five-minute header and body idle timers cannot cut the request short. A single abort signal covers the local model check and inference together. Explicit host transports are retained for API calls. Providers and external network infrastructure can impose shorter limits. HTTP 429, 502, 503 and 504 responses honor the [Retry-After field](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3) when present. The scheduler tries other eligible connections or waits up to 90 seconds. A longer required wait or HTTP 401, 403 or 404 excludes the connection for this run. Stop cancels the delay.

The per-run call cap includes planning, negotiation, review, retries and repairs. It ranges from 3 to 40. Every API attempt reserves the priced input byte length plus a 1,024-token allowance and 4,096 output tokens before dispatch. Concurrent jobs see each other's reservations. Accounting uses reported USD where available, then a price-based estimate, then the reservation if usage is missing. This is a local dispatch guard. Model overhead, hidden reasoning, cache discounts, vendor retries, external CLI settings and changing prices can differ from the estimate. The provider controls the final bill.

[Call history](../src/ui/usage.tsx) shows dispatches with outstanding or missing receipts. Measured parallel time uses a sweep of paired dispatch and receipt timestamps. An interval counts once whenever two or more calls overlap. It includes provider and transport latency.

[Report generation](../src/core/report.ts) accepts a fixed set of optional fields. The default uses built-in role names or numbered aliases, billing channels and timing. The workspace requests a preview and submits its digest for saving. The service regenerates it, checks the digest, writes a fresh file under `reports` and reads the result back. The monitor cannot preview or save a report.

## Isolation and recovery

[files.ts](../src/core/files.ts) reads a limited snapshot of explicitly selected UTF-8 text. It rejects root paths, unsafe names, links, hard-linked files, unexpected aliases, common secret patterns and out-of-scope overwrites. Every file is checked again before delivery. New files use exclusive hard links from staged files, so a competing creation fails. Replacements use same-directory temporary files and rename. On an error, completed writes are rolled back in reverse order where still safe. Recovery is best-effort. There is no transaction across filesystems. Use trusted local filesystems with hard-link support and keep backups.

[workspace.ts](../src/core/workspace.ts) creates an independent repository from authorized files. Each proposed change set is committed on a separate [Git worktree](https://git-scm.com/docs/git-worktree) branch. Temporary checkouts are removed after the commit, while the private branch remains available. The final reviewed tree is committed on its own main branch. Nothing stages, commits or pushes in the user's repository. The worker passes [core.longpaths](https://gitforwindows.org/faq.html) to private Git commands and uses short, unique checkout and recovery directories. With no Git, or on Windows when a long private root would leave too little room for worktree metadata, independent directories preserve separation without commit history.

Pause prevents the next dispatch. Stop aborts HTTP signals and terminates CLI process trees. A terminal worker failure cancels sibling work. The scheduler waits for already running workers to settle before recording the final status. Remote providers may already have counted a request. On a system crash, check the project and vendor usage before resuming.

[Checkpoint recovery](../src/core/checkpoint.ts) records the validated results of completed steps alongside their receipt in the same SQLite commit. Steps have a deterministic key including operation, role, job, revision, instruction and inputs. Replaying the graph reuses only matches, revalidates their contents and avoids duplicating the original handoff. This private journal can contain draft text. It is excluded from window snapshots and reports. Only a specific main-window recovery preview returns the saved proposals. The journal is removed before automatic delivery or approval.

The recovery scope covers the project, input digest, request, effective roles, authorized profiles, stored key revisions and reviewer group. It cannot bind external CLI identities. A user must confirm again. A recovery attempt creates a fresh private workspace, retains the run ID and receipts, and never automatically writes recovered proposals. Unsettled paid requests block recovery. Interrupted requests can consume subscription allowance even when their replies are missing. A user can authorize an exact increase only after exhausting the call limit, up to 40 total. The preview digest binds the chosen increase. It leaves the original request, planning limit, candidate set and API dollar budget unchanged. A previously settled conflict is never reopened to insert optional discussion. There is no remote job resumption protocol.

## Extending a provider

Add the service identity and billing class to [shared.ts](../src/shared.ts), a transport and receipt parser to [providers](../src/providers), then a fixture that exercises authentication, cancellation, missing units, malformed replies and error redaction. Keep credentials outside prompts and telemetry. Add a distinct profile when a service supports more than one billing source. Document official authorization, region, tool access and which parts were tested against a live service.
