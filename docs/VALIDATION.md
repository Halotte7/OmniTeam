# Windows verification · Windows 实测记录

## 0.8.0 · 一把密钥，多个型号

2026-12-21，Windows x64。使用临时配置、测试密钥和本机回环服务。全程没有调用真实付费 API 或订阅推理。以下分开记录了真实桌面交互、调度行为和测试服务的固定回复。

| 场景 | 实测 |
| --- | --- |
| 自动化 | TypeScript 类型检查、格式检查、171 项测试全部通过。13 组原生冒烟检查覆盖加密、共享授权、冲突、文件写入、报告及挂件。 |
| 预算入口 | 同时启用已有登录状态的 Codex 和一个 DeepSeek 测试连接。0.7.0 的任务页看不到预算输入框，0.8.0 可看到 1 个。先选型号或先填金额均可，留空和 0 都禁止 API 派发。 |
| 配置与授权 | 批量保存 Flash 和 Pro，复用已保存的测试密钥补加型号。覆盖旧别名去重、不同端点隔离、独立价格和等级、低于 1 美元的小数、自填价与未定价混用、批量失败回滚、只选一个、指定角色和恢复自动路由。 |
| 任务交付 | 在临时测试副本中用本机固定回复替换网络传输，验证查询型号、填预算、检查预留、负责人 Flash → 开发 Pro → 分析 Flash → 开发 Pro → 审核 Flash。工作进程完成一次问答和审核，审批前项目文件不存在，批准后核对原文。替换传输的代码仅在测试目录运行。 |
| 调度保护 | 服务测试验证授权不足时 0 次请求、同一密钥认证或余额错误时整组停止重试、单个型号不可用时可选其他已授权型号。并行请求等待预留释放，暂停、暂存和停止不追加派发。 |
| 跨厂商 | 使用测试凭据校验各自的目标地址和授权头。DeepSeek 两个型号分工，指定 Qwen 独立审核。另测 401 后组内停用，未授权备用厂商时即结束，显式授权后才交给另一厂商。 |
| 长响应 | 启动两个并行的本机请求，分别等待响应头和响应体 315 秒。暂停期间无提前重试或新派发。恢复后全程完成 40 次请求、8 个文件，峰值并行度 4。 |
| 工作台与挂件 | 25 个工作流视图、40 个任务视图。22 项任务、66 次本机请求验证翻页、键盘选择和原地预览。挂件核对交接、成员筛选、折叠、缩放和暂停恢复。 |
| 压力与恢复 | 正式构建连续完成 12 轮、480 次本机调用和 96 个测试文件。暂停暂存后，新工作进程复用 5 个已完成步骤并完成后续 35 次调用。另测 3 次受控中断、2 次确认恢复，没有自行重发。 |
| 安装与升级 | 验证便携 ZIP、安装程序和独立卸载。0.7.0 → 0.8.0 临时升级保留主题、记忆、模型和待审批提案，未重发或提前写入。 |

标准用户目录安装完成后，19 个程序文件逐个匹配，桌面与开始菜单快捷方式均指向新版。升级前后原有数据库 SHA-256 一致。本机首次直接从开发目录运行安装包退出，使用标准用户临时目录中的同一份已核验安装程序成功，无需更改系统安全设置。

[Windows 操作演示](media/api-routing.mp4) 时长 36.84 秒，展示从选择多个型号到确认授权的真实窗口截图。演示止于确认页。任务中是否用到某个候选取决于实际回复、角色、可用性与剩余预算，费用预留不代表服务商实际扣款。

### Reproduce the Windows checks

Use Node.js 24 and Windows x64. Run from the repository root after `npm ci`. The last command additionally requires the published 0.7.0 installer under `release/v0.7.0/` with its original checksum.

~~~powershell
npm test
npm run smoke
npm run dist
$env:OMNI_VERIFY_DIR = (Resolve-Path release/win-x64).Path
npm run verify:budget
npm run verify:api-flow
npm run verify:connections
npm run verify:quick-start
npm run verify:workflow
npm run verify:experience -- --long-list
npm run verify:monitor
npm run verify:continuity
npm run verify:restart
npm run verify:soak -- 12
npm run verify:soak -- 1 --checkpoint
npm run verify:soak -- 1 --slow
npm run verify:install -- --upgrade-0.7.0
~~~

The budget check uses a fresh profile and never launches a task. The API flow runs a temporary test build with a synthetic credential and an in-process transport that rejects unexpected requests. It tests routing and approval, without validating an external account, response quality or real billing.

## 0.7.0 · 从新建到交付

2026-12-21 在 Windows x64 原生桌面窗口上验证。真实模型仅使用本机已有的 ChatGPT 订阅登录。界面压力、文件冲突和恢复测试改用隔离的本机回环服务，避免把测试内容发送给外部服务。

| 场景 | 结果 |
| --- | --- |
| 官方 Codex CLI | 为 8 组、每组 7 人的只读问题自动组队。负责人、分析员、审核员各调用一次，交付 `56`。没有调用付费 API 或写入项目。保存的答复与原文相同，能按 `56` 找回、预览，再起草下一轮。写草稿没有继续派发。[演示](media/quick-start.mp4) · [该次回执](media/quick-receipts.json) |
| 创建和跟进 | 两个隔离项目在同一窗口分别保存草稿。测试切换、恢复、清除付费和自动写入授权、运行时起草、回到当前任务及原地预览。跨项目读取被拒绝。 |
| 任务列表 | 22 项任务使用 66 次本机回环调用。验证 20 条一页、上下键、快速输入后回车、状态筛选、目标和结果摘要、清除筛选、返回列表。键盘选中末项时，320 和 1280 像素窗口都能看到搜索栏和目标行。 |
| 查看与完成 | 40 个界面检查覆盖深浅主题、草稿、交接、审批和结果。代码及表格按文本安全渲染，外部图片与链接未加载。用测试剪贴板核对整段答复和单段代码。审批前文件未落地，批准后两份文件内容逐字节一致，另外验证了取消及拒绝。 |
| 原生界面回归 | 19 个布局检查含窄窗、200% 缩放、从右至左布局和长文本。另测 25 个工作流视图、三种初始登录状态、模型编辑、挂件跳转、折叠、缩放、暂停和停止。 |
| 可靠性 | 3 次受控进程中断，2 次确认恢复，无自动重发。8 轮压力测试完成 320 次回环调用，峰值 4 路，64 份测试文件。进程重开后，核对了 3 组嵌套问答、记忆快照和续跑授权。 |
| 安装 | 用临时目录检查便携 ZIP 和安装程序。0.6.0 升级保留模型、主题、记忆和待审批提案。升级没有写项目文件，确认后验证文件原文。单独卸载测试副本。 |

安装前的候选构建和安装后的正式目录各验证一次，合计 6 次订阅调用。上方演示和匿名回执取自后一次，3 次调用合计 40,763 个输入和 140 个输出 Token。34 秒演示使用真实界面截图压缩等待时间。升级后逐个核对了 19 个安装文件、桌面与开始菜单快捷方式，安装前后原有数据库文件的 SHA-256 一致。

### Reproduce the workspace checks

Use Node.js 24 on Windows x64. After `npm ci`, run these commands from the repository root. The native checks use temporary profiles. The upgrade check needs the verified 0.6.0 installer under `release/v0.6.0/`.

~~~powershell
npm run check
npm test
npm run smoke
npm run verify:experience -- --long-list
npm run verify:workflow
npm run verify:connections
npm run verify:quick-start
node scripts/layout.mjs
npm run verify:monitor
npm run verify:continuity
npm run verify:restart
npm run verify:soak -- 8
npm run dist
npm run verify:install -- --upgrade-0.6.0
~~~

For a separate test in the current user's Programs folder, run `node scripts/verify-install.mjs --user-location --upgrade-0.6.0` with a Node installation that can create a temporary user application directory. The test uses a disposable standalone installation and preserves the registered app. If the npm runtime lacks that access, the command above tests the same upgrade under the checkout.

To exercise a release build, set `OMNI_VERIFY_DIR` to its installation directory. Run `node scripts/first-run.mjs` with the CLI installed to check sign-in guidance in three temporary CLI homes. For an optional live run with an existing ChatGPT login, use `node scripts/quick-start.mjs --confirm-subscription --receipt --capture`. This consumes subscription usage. Review the resulting test screenshots before making a demo with `node scripts/setup-tour.mjs <capture-directory>` and FFmpeg. The walkthrough uses native screenshots with waiting time compressed.

The release has no publisher signature. Provider pricing, actual paid inference, cold sign-in with a new account and cross-platform packaging were outside this UX check.

## 0.6.0 · 模型搜索与直接启动

在 Windows x64 上使用隔离项目和 0.6.0 发布构建验收。下方数量是 2026-12-21 当次观察，目录条数会变化。

| 用例 | 实际结果 |
| --- | --- |
| 原生 EXE 和本机 ChatGPT 登录 | 在空白项目里让团队计算 8 组、每组 7 人。选择「只读」，点击一次启动，直接进入规划。负责人自行分配给 Analyst，Reviewer 复核后交付 `56`。3 次成功的订阅调用，40,771 个输入和 141 个输出 Token，未使用付费 API，未改动项目文件。[回执](https://github.com/Halotte7/OmniTeam/blob/v0.6.0/docs/media/quick-receipts.json) · [结果](https://github.com/Halotte7/OmniTeam/blob/v0.6.0/docs/media/quick-result.png) |
| 公开目录 | 原生窗口从 OpenRouter 获得 427 条可用文本报价，从 Models.dev 获得 59 条 Qwen 报价。测试不发送账号密钥。该结果不能证明厂商账号权限。 |
| 模型编辑 | 搜「通义千问」和 `deep seek`，键盘选择后服务商随之变化。核对自动填入、替换和恢复价格。逐字符输入 `0.035` 和 `.0095`，保存后重开值相同。拒绝不完整或非正数报价，旧报价在取消编辑后保留。 |
| 密钥、计价和任务授权 | 合成密钥仅在同一服务商和目标复用，跨厂商操作被拒绝。未定价的连接无法参与。API 预算 `0.035` 进入内联核对，取消后没有派发。四个订阅通道和本地表单不展示单价框。 |
| 桌面回归 | 25 个工作流视图，19 个布局检查，3 种初始登录状态各 3 个宽度。验证悬浮窗交接、折叠、缩放、暂停和停止。新增共享记忆、连接变化、自动投递、文件输入和 API 均不能直接启动。 |
| 中断和压力测试 | 受控回环服务。3 次进程中断、2 次确认恢复，无自动重发。15 轮共 600 次调用，峰值 4 路，120 个测试文件。另一次 40 调用测试在第 5 条回复后暂存并恢复。两条慢请求各等待 315 秒，暂停时没有额外派发或提前重试。 |
| 安装与迁移 | 便携版解压启动。独立目录安装 0.5.0，创建模型、笔记和一项待审批交付，覆盖升级到 0.6.0。确认前项目目录保持为空，确认后逐字节匹配输出。测试安装卸载完成，保留原系统记录。 |

[35 秒演示](https://github.com/Halotte7/OmniTeam/blob/v0.6.0/docs/media/quick-start.mp4)使用原生窗口实测截图，等待时间已压缩。修改低价是输入演示，没有保存或调用该 API。真实推理使用官方 Codex CLI 和 ChatGPT 订阅。三名角色分别请求同一连接，并未验证不同厂商的真实账号。订阅 Token 不代表剩余额度，目录参考价也不代表实际账单。

### Reproduction

The [walkthrough](https://github.com/Halotte7/OmniTeam/blob/v0.6.0/docs/media/quick-start.mp4) uses captured Windows screens with compressed waits and optional English subtitles. Its three calls used one real Codex subscription connection. The separate listing, failure and stress fixtures do not use a paid account. The routing and permission tests exercise the bundled worker. The unit suite passed 153 tests.

~~~powershell
npm run check
npm test
npm run smoke
npm run verify:connections
npm run verify:connections -- --public
npm run verify:quick-start
npm run verify:workflow
node scripts/layout.mjs
node scripts/first-run.mjs
npm run verify:monitor
npm run verify:continuity
npm run verify:restart
npm run verify:soak -- 1 --checkpoint
npm run verify:soak -- 15
npm run verify:soak -- 1 --slow
npm run dist
npm run verify:install -- --user-location --upgrade-0.5.0
~~~

`--public` fetches public catalogs. The upgrade check expects the matching historical installer under `release/v0.5.0/` and verifies its pinned hash. To opt into a real subscription test, set `OMNI_VERIFY_DIR` to a verified 0.6.0 installation and run `node scripts/quick-start.mjs --confirm-subscription --receipt --capture`. This consumes subscription usage in an isolated test profile. Review the printed capture directory for privacy. To prepare a local preview with FFmpeg, run `node scripts/setup-tour.mjs <capture-directory>`. It expects the same three-role sequence. Do not publish a different run under those captions.

## 0.5.0 · 从自主协商到隔日交付

在 Windows 11 x64 的隔离项目中实测。下表中的目标、规则和数字是用于公开验收的示例。真实调用经官方 Codex CLI 的 ChatGPT 订阅和临时运行的本机 Ollama 完成。没有调用付费 API。客户端没有保留账号信息或额度数值作为公开证据。不同模型可能选择别的同事、直接给出结论，或者达不到验收条件。

The live checks use public examples in fresh Windows profiles. The reviewer is a separate role. In these runs it shared the leader’s provider. A separate controlled test covers provider separation. No paid API account participated in the live runs. No simulated conversation is included in the application.

### 真实模型 · Live runs

| 输入和实际结果 | Requests and handoffs | Reported input / output tokens |
| --- | --- | --- |
| [只给业务目标](media/goal-only-receipts.json)。未要求讨论，未指定角色。审核员要求把公示中的电量统一为两位小数。负责人直接修订并送回复核。 | 5 Codex calls, 6 messages. No optional questions. | 69,440 / 1,057 |
| [核清两个争议](media/autonomy-receipts.json)。目标要求核实单位和计费顺序，没有指定提问者、答复者或模型分工。审核退回本地初稿后，负责人先问研究员，再把已核实的数值带给分析员。 | 8 Codex calls and 1 local Qwen draft, 10 messages. Codex handled both questions and their replies. | 115,733 / 1,438 |
| [修订策略调整前 · 混合团队](media/final-team-receipts.json)。Codex 规划并审核，Qwen 起草。交付含 62 个非空白字符，业务目标未要求讨论，团队直接完成。 | 2 Codex calls, 1 local Qwen call, 4 messages. No optional questions. | 28,455 / 623 |
| [混合团队 · 模型切换](media/reviewed-team-receipts.json)。研究员先核计费，审核退回后负责人再核单位。两次都自行选择分析员。第 3 次调用未通过内容核验，重试才产生答复。 | 9 successful Codex calls and 1 failed local attempt. Two pairs of questions and answers, one during drafting and one during revision. | 129,655 / 1,369 |
| [混合团队 · 只给目标](media/direct-team-receipts.json)。Qwen 起草，审核员识别出依据中的三位小数与两位显示规则不一致。负责人直接修订，复核通过。 | 4 Codex calls and 1 local Qwen call. No optional questions. | 56,529 / 1,176 |

以上任务各自使用空目录。项目内的 `PV = 光伏` 术语找到了电价和计费规则。预览同时保留通用显示约束，未选中仅供内部查阅的采购日期或无关的车库通知。电量原值为 1.875 kWh，公示保留 **1.88 kWh**。按原值乘以每千瓦时 1.20 元，得到 **2.25 元**。脚本在审批前检查目录为空，审批后读回 `meter.txt`，与完整提案比较。上述数字只验证题设计算，无法证明电表的真实性。

The [memory preview](media/recall.png), [first question](media/relay.png) and [review thread](media/handoffs.png) come from the mixed run. The [two-window view](media/coordination.png) shows the second question alongside the first reply. Each message links to a successful receipt. The original draft was produced by Qwen2.5 1.5B through Ollama 0.40.25. The reviewer requested evidence of both checks and removal of a drafting note. Each decision to ask, answer or revise came from a model. The test did not set workers, assign models to roles or select a question pair. The user goal in that run **did** request two checks. The goal-only run requested neither.

The first two recordings are from an early 0.5.0 candidate. The third used a later candidate with the first local character checks. The last two use the same build, immediately before the memory performance change. All five traces predate the final memory cache. The release reuses in-memory word counts, generates explanations on demand and also checks for missing single-file deliverables. A development run received model approval for a notice containing 103 non-whitespace characters despite a limit of 100. The test stopped before any project write. The release recognises a narrow set of Chinese whole-file limits and checks them locally. In another run the local check caught 110 characters. Two consultation replies corrected the disputed facts but the reviewer still found inconsistent precision. That run stopped before delivery. A local correction now leaves room for two reviewer corrections within the original spending and call limits.

**模型切换示例的实际顺序有偏差。** 同一目标在新构建中先由研究员向分析员核实计费，再由负责人补核单位。与目标中“先换算、再核计费”的同事核实顺序不完全一致。审核员最终认可了两处核实和成稿内容。自动模式依据模型判断是否求证、何时求证，不能保证自然语言中的流程顺序。严格的顺序要求仍需核对记录。第 3 次调用由本机 Qwen 处理，复述了原题。系统计入这次用量，保留分析员角色，换到已授权的 Codex，只有第 4 次调用才产生有效答复。该次运行的 9 份有效回复均来自 Codex。实际交付 50 个非空白字符。

Receipts include worker and UI hashes. Counts include repeated context and reported usage from failed attempts. Subscription token counts do not reveal quota remaining or fees. A development run reached a four-minute timeout on a small local model. The released worker reads Ollama progress without saving incomplete messages and rejects repeated output. Hardware and model quality still matter.

### 发布程序上的本机模型 · Local-only release check

在没有订阅连接和 API 连接的临时项目中，使用发布程序连接本机 Ollama 和 Qwen2.5 1.5B。目标只提到 ORBIT 和输出文件名，未给出问候语。项目保存了术语 `ORBIT = 星环`、星环的正式问候语、一条仅供手动共享的旧值，以及一条无关的仓库通知。授权页仅包含术语和正式问候语。

较早版本中模型找到了答案，但只写在工作摘要里，审核员也错误地通过了空文件列表。新版会检查明确指定的单一文本交付。实测中规划、分析、设计、负责人补稿、审核共 **5 次本地调用**，模型报告输入 3,391、输出 307 Token。挂件无权批准。主窗口批准前目标文件不存在，批准后读回的 `greeting.txt` 与提案逐字一致，去除两端空白后的内容为 `Hello OmniTeam`。这次各角色共用一个本地模型。随后工作台的“核对争议”示例补上了具体文件和字数要求。对照两次打包，负责协作、检索、审核和写入的 `worker.cjs` 校验值相同。

The [native local test](../scripts/local-window.mjs) uses an empty profile and no paid or subscription accounts. It checks the selected IDs, consent preview, monitor permissions, billing category, the absence of a project file before approval and its exact bytes after approval.

### 隔日恢复 · Across a change of date

**真实订阅跨日续跑。** 在本机时间 12 月 20 日 17:49:26 用早期 0.5.0 暂存图书馆席位任务。保存计划及分析员的文件草稿后，另给项目增加一条“下月新增 20 席”的记忆，切到另一个项目并退出。用发布版本对应的界面和工作进程，在隔离的 Windows 原生调试窗口重开，23:56 只读检查仍为 2 次调用。12 月 21 日 00:01:02 从跨项目待办确认续跑。原先 3 条记忆和两份回复、消息、授权范围均匹配。未带入新计划、车库通知或手动共享的内审记录。全程使用系统实际时间，没有重启电脑。

[续跑预览](media/resume.png) · [调用与交付回执](media/overnight-receipts.json)。只新增一次 Codex 审核。目录在批准前为空，00:01:28 批准后读回 `seats.txt`，与先前准备的内容一致，东区 28 席加西区 14 席得到 **42**。暂存至确认间隔 6 小时 11 分 35.664 秒。累计有效工作时长从 49.383 秒增至 75.431 秒。共 3 次订阅调用，报告输入 41,243、输出 317 Token。

A real Codex task was saved before the local date changed and resumed in a later build after midnight. The new host restored two replies and their original authorization scope from SQLite. It issued only the review request after confirmation. The manual write was a separate action. The test covers application restart, a build change and the local date boundary. A system reboot and power loss were outside this test.

**四名成员在等待答复时暂停。** 另两项受控测试分别从本机 18:12:33 和 19:46:29 持续暂停到次日 00:00:59 和 00:01:06，间隔约 5 小时 48 分和 4 小时 14 分。第二次使用与发布包一致的工作进程。暂停期间调用数停留在 5，事件与有效用时均无变化。通过挂件接口暂存后重开工作进程，测试程序重新确认，下一批四个请求都对应原来的提问。两项测试分别补完余下 35 次调用，各自核对了 46 条交接和 8 份文件。

**协商中的回复跨过午夜。** 从 20:01:08 开始，六个子任务使用本机测试服务，最多四项并行。23:53:55 通过挂件接口发出暂存请求时，最后一处文件冲突的讨论尚未返回。次日 00:06:09 收齐第 34 份回复，累计有效工作 4 小时 5 分 1.813 秒。重开独立工作进程，先检查缺少确认时无法继续。确认后复用 7 处决定与第 8 处建议，只补 6 次调用，包含最后一处仲裁和两轮修订。全程 40 次请求，核对 46 条交接与 8 份文件。与实际订阅测试分开，该组的回答来自受控服务。7,336 次状态读取的第 95 百分位为 4.3 毫秒。

### 可重复的受控测试 · Controlled tests

- Windows 下 TypeScript 检查及 **136 项测试**通过。测试包括多层转询、问题回到原提问者、失败后另选成员、禁用协商、并发时的次数预留、每步中断复用、输入撤回和跨项目隔离。本机核验测试覆盖连续两轮超限、次数耗尽和修订中暂存再恢复。针对“本机拒绝一次、审核要求两次修订、中途两次咨询”的路径，在第 1–12 份有效回复后逐一重开 SQLite，得到相同的交接记录和审批稿。修订合计最多三次，不能突破原始调用与费用上限。
- [记忆检索基准](../scripts/recall-benchmark.ts)覆盖校园、仓储、媒体三个独立示例项目，共 135 条记录和 132 条人工标注的中英文查询。必需条目命中 122/123，共 166 次补充选择，1 次无关选择。130/132 个查询命中全部必需项且没有误选。两处偏差分别是没把“交通费用”推断为“停车费”，以及通用的 supplier 命中了无关政策。前两组用于调优，后增加的媒体组为 26/26。这些结果不代表通用准确率。检索只在项目内做词项匹配和一跳别名扩展。
- 在这台机器上连续改变目标，测量 60 条长记忆时的检索开销。每项使用 25 个样本。每次使用新记忆对象并生成匹配理由，中位数为 47.52 毫秒。复用同一项目对象后，打开选择器所需的匹配与解释计算为 10.06 毫秒，只取授权顺序所需的计算为 0.59 毫秒。计时只覆盖检索函数，未计入窗口绘制、磁盘访问或模型响应。每次都比较了完整解释和入选顺序。
- The desktop continuity check used a loopback service to exercise three nested question/answer pairs. Shelving drained outstanding work. After switching projects, adding a new note and reloading, the original selected text stayed fixed. Ten unique requests and one approved result were checked. A second run closed the native debug host and reopened the same profile. A separate test killed three disposable workers, required two confirmations and read back two files. It found no automatic replay. A four-day gap in the SQLite unit test used a controlled clock.
- A five-adapter interoperability test injected a local transport. OpenAI Responses planned, Claude and Gemini worked concurrently, DeepSeek answered a specialist request and combined results, and Qwen reviewed. The test checked the requests, returned data, nested handoffs and receipts. These were protocol checks with no vendor account.
- 100 个连续任务在同一工作进程和 SQLite 配置中完成了 **4,000 次本机请求、4,600 条交接和 800 个已批准文件**。每个任务含 6 项工作、最多 4 项并行、8 个文件冲突和两次修订。两个请求分别延迟 315 秒才返回响应头或正文，暂停期间没有提前派发或重试。总时长 544.44 秒。4,413 次读取状态的第 95 百分位为 84.5 毫秒，最大值为 294.4 毫秒。该结果只代表这台机器与此次负载。
- [流式超时检查](../scripts/stream-timeouts.mjs)采用实际系统时间和本机测试服务。4、10、20 分钟三档首次请求分别在 240.003、600.012、1200.006 秒后终止。10 分钟档没有收到响应头，其余两档只收到部分正文。每个超时的任务只重试一次，同时运行的其他任务未被重发。20 分钟档中的另一项请求持续 630.009 秒后正常完成。三组均完成审核，每组批准 2 个文件并重开核对。
- Native smoke checks covered 25 workflow views and 19 layout cases including 320 px width, dark mode, 200% CSS zoom and mirrored layout. Four clean-start conditions were checked at three widths each, including a missing CLI. At 150% Windows display scaling the monitor measured 455 × 600, 534 × 705 and 695 × 917 physical pixels at 85%, 100% and 130%. Its folded viewport measured 306 × 62 CSS pixels. At 320, 960 and 1280 px the sample task showed the output name and character limit before dispatch. Cancelling at that point created no run or request. Tests matched the monitor events to the worker, clicked through to the corresponding receipt, checked privacy mode, paused and resumed.
- 分别从已发布的 **0.2.0、0.3.0、0.3.1 和 0.4.0** 安装器进行隔离升级。主题、模型、记忆、待批准提案、原调用次数均保留。额外的 0.4.0 中断咨询保留了 3 份有效回复和 1 次未收到回复的派发，确认后仅新增 2 次调用。独立安装、便携解压、双窗口、二次启动唤回与卸载测试通过。

### 本机更新 · Installed version

以当前用户从 0.4.0 原位升级到 0.5.0。核对注册版本、桌面与开始菜单两个快捷方式，以及安装目录的 19 个程序文件。全部文件的 SHA-256 与发布构建相同。随后用已安装的 `OmniTeam.exe` 及内置工作进程启动隔离的空白测试配置，识别现有官方 ChatGPT 登录，界面显示了 Codex 返回的额度窗口。单次订阅试运行成功，测试前后任务历史均为空。未读取或发布用户项目作为示例。安装器与应用程序尚未代码签名。

The installed Windows app detected an existing Codex login, displayed the official usage windows and completed a separate subscription probe. The probe used an isolated empty project. A first browser login with a new account, a signed installer, macOS and Linux were outside this release check.

### 本地复验 · Reproduction

On Windows x64, use Node.js 24, Git, WebView2 and the dependencies pinned in the lockfile. `npm run smoke` builds the isolated debug host. The following checks use temporary profiles and local responses. No service login is required.

```powershell
npm ci
npm test
npm run smoke
npm run verify:monitor
npm run verify:workflow
npm run verify:continuity
npm run verify:restart
npm run verify:soak -- 1 --checkpoint
npm run verify:soak -- 1 --pace-seconds=1
npm run verify:soak -- 100 --slow
node scripts/stream-timeouts.mjs --wall-clock
node --import tsx scripts/recall-benchmark.ts --details --timings
```

To run the local example, install the test model in Ollama and start the local service. The following command uses the debug host unless `OMNI_VERIFY_DIR` points to a packaged build. The script uses loopback port 11434 by default. For a different port, set `OMNI_OLLAMA_PORT`.

```powershell
node scripts/local-window.mjs qwen2.5:1.5b --from-memory
```

For a manual pause across midnight use `npm run verify:soak -- 1 --checkpoint --hold` in an interactive terminal. With four outstanding questions it waits up to 12 hours for the word `continue`. It then checks elapsed time, parks the task through the monitor operation, starts a fresh worker, confirms access and verifies the remaining 35 calls.

To test extended work across a change of date, use `npm run verify:soak -- 1 --pace-seconds=735` around four hours before local midnight. The loopback fixture holds 20 successive groups of requests for 735 seconds each. During the eighth file discussion, it asks the worker to stop dispatch and collect the pending reply. After a fresh start and confirmed recovery, it checks the previous seven decisions, the eighth proposal, six remaining calls and all eight files. This mode takes about 4 hours 5 minutes. It uses the system clock and a temporary profile. The one-second variant exercises the same logic without requiring a change of date.

**以下是单独的订阅实测，会消耗订阅用量。** 请在测试账户已通过 Codex CLI 官方 ChatGPT 登录、且有可用额度时运行。用 `OMNI_VERIFY_DIR` 指定测试程序所在目录。自动组队脚本默认使用当前用户安装目录，`--local` 需要已经启动的本机 Ollama 和对应模型，非默认端口可用 `OMNI_OLLAMA_PORT` 指定。不要将已有项目、登录目录或密钥当作测试输入。验收程序只使用自带的公开示例。

```powershell
$env:OMNI_VERIFY_DIR = (Resolve-Path 'release/debug').Path
npm run verify:autonomy -- --implicit --confirm-subscription
npm run verify:autonomy -- --implicit --local=qwen2.5:1.5b --confirm-subscription
npm run verify:autonomy -- --local=qwen2.5:1.5b --confirm-subscription
npm run verify:overnight -- --prepare --confirm-subscription
```

By default the overnight check expects the **same debug build**, Windows account and temporary directory throughout. To test an upgrade, keep the original application directory intact and pass its absolute path with `--upgrade-from=ORIGINAL_DIR` when inspecting or resuming with the new debug build. The script checks both builds before continuing. Keep the printed ID private. Run `npm run verify:overnight -- --inspect --id=YOUR_ID` for a read-only preview with no new inference. On a later local calendar day run `npm run verify:overnight -- --resume --id=YOUR_ID --confirm-subscription`. It refuses same-day resumption. Keep the profile under the Windows temporary directory until verification ends. Do not publish its contents, private state file, login details or personal project material. A release EXE permits fresh disposable acceptance profiles only.

The [87-second demo](media/OmniTeam-demo.mp4) is an annotated sequence of actual Windows screenshots with compressed waits and optional English subtitles. [The tour script](../scripts/tour.mjs) requires FFmpeg, the matching builds and the original three reviewed capture directories (first mixed run, overnight run and model-switch run, in that order). Use `--capture-dist=PATH` and `--route-dist=PATH` to point to the respective original bundles. It checks the exact story before applying its captions. Another run can produce different steps. Inspect the captured material before sharing it.

---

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
- The [archived 53-second demo](https://github.com/Halotte7/OmniTeam/releases/download/v0.4.0/OmniTeam-demo.mp4) shows the actual main and monitor windows captured from a 0.4.0 candidate before the long-timeout transport fix. Re-encoding shortened waits. The example does not contain a quota reading, command history or private project data.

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
