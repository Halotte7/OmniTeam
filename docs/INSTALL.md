# 安装与配置 · Installation

[中文首页](../README.zh-CN.md) · [English overview](../README.md) · [安全边界](../SECURITY.md)

## Windows x64

推荐使用更新后的 Windows 11 x64，已验证环境为 Windows 11。安装程序允许 Windows 10 及以上版本。应用依赖当前用户可用的 [.NET Framework](https://dotnet.microsoft.com/download/dotnet-framework) 和 [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。如希望保存 Git 历史，请安装 [Git for Windows](https://git-scm.com/download/win)。没有 Git 时，每份稿件保存在独立目录。

1. 从 [GitHub Releases](https://github.com/Halotte7/OmniTeam/releases) 获取一个 Windows 构建和 `SHA256SUMS.txt`。预览版未签名。使用 PowerShell 核对文件，结果应与同版本清单一致。若不一致请不要运行。
2. 运行 `OmniTeam-0.8.0-Setup-x64.exe`，默认安装在 `%LOCALAPPDATA%\Programs\OmniTeam`。也可以将 `OmniTeam-0.8.0-Windows-x64.zip` **整个目录**解压到可写位置。不能单独复制主程序。
3. 选中桌面快捷方式选项，也可以从开始菜单打开。双击 `OmniTeam.exe` 即可，应用已带 Node.js 运行时。请保留同目录的 `runtime`、`ui`、`worker.cjs` 等文件。
4. 首次进入时打开「模型连接」。只配置你愿意分享内容的服务。不需要账户的本地方案见下文。

```powershell
Get-FileHash -Algorithm SHA256 .\OmniTeam-0.8.0-Setup-x64.exe
Get-FileHash -Algorithm SHA256 .\OmniTeam-0.8.0-Windows-x64.zip
```

The installer and ZIP share the same per-user data. The portable ZIP refers to the program files. It still saves data under Local AppData. The installer supports `/STANDALONE=1` to skip the uninstall registry entry and shortcuts, while retaining an uninstaller inside the chosen folder. This mode has been tested in an isolated directory. The standard per-user installer was also tested with its Start menu and optional desktop shortcuts. Both launch the native EXE directly.

### 从 0.2 至 0.7 升级

先完成或停止正在运行的任务，备份重要项目，关闭主窗口，再运行新版安装包，沿用原安装位置。应用数据独立保存在 `%LOCALAPPDATA%\OmniTeam\data`。已验证旧版待审批任务能保留，升级不会代你同意写入。没有写后核对时间的旧记录可以打开「交付结果 → 核对现状」检查当前内容。0.3 及更早版本的任务没有保存分步记录，无法从断点继续。0.4 的已保存进度沿用原问答协议和授权，升级不会自动给旧任务增加协商轮次。

新版保留已有模型的填写值。旧版如果曾把小数录成整数，请在「模型连接」检查显示的输入价和输出价。点「核对价格 → 应用目录价」，核实后保存。使用折扣套餐的用户可直接保留自定义报价。

Open the new installer with the old workspace closed. Keep the same install directory. A second launch restores the existing window. If you close it during a task, the Windows host asks whether to stop and quit. Choose **否** to minimize and keep working, or **取消** to stay in the workspace.

## 选择连接 · Providers

### Codex CLI / ChatGPT

按 [Codex CLI 官方说明](https://developers.openai.com/codex/cli/) 安装官方工具。订阅由用户自行提供。已使用 ChatGPT 登录的电脑会自动检测，不需要 API Key。初次使用可以从工作台直接选择「登录 ChatGPT」，或打开「模型连接 → 登录 ChatGPT」，在官方页面完成认证。如果尚未安装 CLI，点击「安装说明」，安装后再点「重新检测」。也可用下方命令检查本机环境。

- **登录检测**只检查官方 CLI 返回的身份和目录状态。API Key 登录、未知状态、明确的初始化权限错误均会阻止该连接参与订阅调度。
- **试运行**需确认，会发送一条固定请求并消耗订阅用量。它检查是否收到了预期回复，不发送项目文件、目标或记忆。登录成功与试运行通过分别显示。
- **查询额度**通过 [Codex App Server](https://developers.openai.com/codex/app-server/) 的 `account/rateLimits/read` 读取已用百分比、周期和重置时间。查询不发送模型提示词，不触发额度重置。只显示官方报告的窗口，没有数据时显示「额度未知」。快照最多保留十分钟，过了重置时间即隐藏。账号发生变化时请重新检测。快照无法换算为账单金额或可用请求数。
- **独立登录**适用于原有 CLI 使用 API Key、其登录目录被阻止写入，或 `CODEX_HOME` 指向不存在的文件夹或普通文件时。应用为官方 CLI 设置独立的 `CODEX_HOME`，位于应用数据目录下的 `.codex-cli`。成功后才切换连接。使用同一独立目录的配置共享登录。可在「编辑」里切回默认方式。请勿分享这个目录或复制登录文件。

```powershell
codex --version
codex login
codex login status
```

Windows 下自动查找 PATH 中的 `codex.exe`，并尝试解析官方 npm 包附带的原生程序。可以在「编辑」中明确填写官方可执行文件的完整路径。模型 ID 留空时由 CLI 决定。已使用 API Key 登录的 CLI 不会被计入订阅。按量付费请另建 OpenAI API 连接。

OmniTeam uses [official authentication](https://developers.openai.com/codex/auth/) and [non-interactive execution](https://developers.openai.com/codex/noninteractive/). It checks the login method before each call, passes the prompt over stdin and reads the final JSONL message and usage. No browser cookies or CLI login tokens are imported. Managed workspaces may restrict execution or model choices.

### Claude Code

安装未修改的 [官方 Claude Code](https://code.claude.com/docs/en/quickstart)。在添加模型时选择所需通道。

- 「订阅 → Claude Code」使用 `claude auth login` 和 `claude auth status`。要求当前版本支持 `--safe-mode`、`--restricted` 和结构化的认证状态。应用只接受能确认的一方 Claude 套餐，会拒绝 API Key、外部令牌、第三方网关和未知状态。子进程不继承 API 密钥。若账户开启了额外付费额度，请先检查厂商的消费设置。
- 「API → Claude Code (API)」使用独立的 API Key。选择型号后系统会匹配参考价，付费前须选定本轮预算。自动执行使用 `--bare`。直接使用 Messages 接口可选「API → Claude」。

Anthropic describes plan usage for [programmatic calls](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan), [authentication](https://code.claude.com/docs/en/authentication), [supported CLI flags](https://code.claude.com/docs/en/cli-reference) and [conditions for products using Claude Code](https://code.claude.com/docs/en/legal-and-compliance). Check current eligibility and organizational policy. OmniTeam ships no vendor CLI, accounts or shared usage.

### Kimi Code / Zcode

均为实验性适配器。先在各自官方工具完成订阅登录，检查计费方式和本机扩展。运行时须单独确认。本应用没有稳定接口核实两者实际使用的套餐，无法限制它们在外部配置中的额外支出。若无法确认，请勿选用。

[Kimi Code](https://moonshotai.github.io/kimi-code/en/reference/kimi-command) 使用无工具、无子代理的[自定义角色](https://moonshotai.github.io/kimi-code/en/customization/agents.html)。[Zcode](https://github.com/zai-org/ZCode/blob/main/apps/zcode-cli/docs/usage/02-cli-reference.md) 显式指定计划模式和工具限制，按官方 CLI 配置选择模型。两者均在临时目录运行。新版 Kimi Code 优先使用标准输入，旧版 Kimi Code 和 Zcode 的提示词可能出现在本机进程参数中。不要用于敏感材料，CLI 的模式也不能代替操作系统沙箱。

Windows 上请使用官方[独立 ZCode CLI](https://github.com/zai-org/ZCode/blob/v4.0.0/apps/zcode-cli/docs/usage/01-quickstart.md)，例如 `zcode-windows-x64.exe`。桌面安装包里的 `ZCode.exe` 是图形前端。OmniTeam 不会解包或执行桌面版内置脚本。任务目录采用[官方运行配置](https://github.com/zai-org/ZCode/blob/v4.0.0/apps/zcode-cli/docs/usage/03-config.md)限制扩展，单独存放会话数据库和日志。未来版本的工具清单可能变化，请先检查个人 CLI 配置。

### Ollama · Local only

安装 [Ollama for Windows](https://docs.ollama.com/windows)。需要严格离线时，在启动 Ollama 前按照[官方 FAQ](https://docs.ollama.com/faq) 设置 `OLLAMA_NO_CLOUD=1` 并重启 Ollama。首次获取模型需要联网，或使用已有模型。

```powershell
ollama pull qwen2.5:1.5b
ollama list
```

在「模型连接 → 添加模型」选择「本地」。Ollama 列表会自动加载，只有一个模型时自动选中。系统默认使用 `127.0.0.1:11434`，可以为每个连接单独选择 1024 至 65535 范围内的本机端口，发送任务前通过 `/api/show` 检查元数据，阻止标有 cloud 或返回远程来源的模型。只用本地模型时请在本轮候选模型里勾选「仅限本地」，调度器也会拒绝混入任何外部通道。**API 预算为零仍可使用已授权的订阅 CLI**。

如果本机 CPU 负担过大，可以在连接设置里限制线程数。以桌面仍可流畅操作为准，留空使用服务端默认值。挂件和主窗里的「已收」数字来自 [Ollama 流式响应](https://docs.ollama.com/api/streaming)的正文大小，Token 只根据正式回执累计。小模型可能误算、跑题或超时，重要结果请自行核对。需要备用模型时，在授权页同时选中另一条满足同一能力要求的连接。

This example is a compact test model. Use a model with sufficient context and instruction-following ability for your project. Ollama must support [structured outputs](https://docs.ollama.com/capabilities/structured-outputs). The host daemon and local model files are part of your trust boundary. See [Ollama cloud](https://docs.ollama.com/cloud).

### API

1. 进入「模型连接 → 添加模型 → API」。先搜厂商或型号，例如 `通义千问` 或 `4o mini`。选中结果后确认服务商、区域及价格，再填密钥。也可在任务输入框下的模型菜单直接添加，返回后继续写草稿。
2. 已选定厂商时，可先粘贴密钥，点「读取账号模型」优先显示账号返回的型号。账号返回的型号带有标记。厂商可能不给予读取权限，也可能返回无法用于当前协议的条目。查询不会发起推理。已录入密钥时，搜索局限在当前服务商。
3. 查看自动匹配的单价、来源和日期。如有私有报价，点「修改」，按美元 / 百万 Token 输入两项正数，允许 `0.035` 和 `.0095`。无法确定价格时可以先保存，连接会暂停参与调度。详见[价格目录和计费边界](PRICING.md)。
4. 同一厂商和完全相同的接口可以选择复用已加密的密钥。更换服务商或自定义地址会清空输入。自己的 API Key 不会传给公共目录。保存后显示的本机密钥状态不能证明推理权限。
5. 可一次勾选同一服务的多个型号，点「保存 2 个模型」等批量保存按钮。每个型号保留自己的价格和等级。点已选型号标签可以单独定价，点旁边的 × 取消选择。若已经保存过密钥，点原连接上的「同密钥添加型号」，只勾选要补充的型号。每条连接可单独停用或删除。
6. 点「用这组模型」或单条连接的「用于任务」。也可以回到工作台打开模型菜单，自由勾选几个候选，或用「只用它」。同时启用订阅或本地模型时，点「只用 DeepSeek」可排除其他通道，前提是可用 API 都来自 DeepSeek。
7. 有可用 API 时，目标下方直接显示「本轮 API 预算」。可点快捷金额或输入 `0.035` 这样的美元小数。金额由本轮全部 API 调用共享。留空或 0 禁用 API。主动勾选了 API 时，请先填写正数或取消勾选。新建任务和重新打开草稿需要重新授权费用。
8. 「按角色指定」可让负责人、执行者或审核员本轮只使用某个型号。其他角色按每步需求自动路由。指定不保证该角色会接到任务，若必须让指定成员工作，请在团队面板选择范围并勾选「每位选中成员都要有任务」。要撤销临时分工，点「恢复自动分配」。
9. 「核对并启动」显示首步预计型号与预留金额。预算不足以支持首步或必需角色时，先改预算或换型号。核对后再点「确认并运行」。[操作演示](media/api-routing.mp4) 使用测试密钥并停在确认页。

Select one or more API models at a single provider. Use **同密钥添加型号** on a saved connection to extend the group. Set a per-task USD budget under the goal, then leave the routing on automatic or choose **按角色指定** to bind individual roles. Check the first-step preview and the recipient list before dispatch. Use **读取账号模型** only when you want an authenticated list from the chosen provider. The [pricing guide](PRICING.md) explains reference rates, offline use and what counts towards the API budget.

| Service | Protocol and official reference |
| --- | --- |
| OpenAI | [Responses](https://developers.openai.com/api/reference/resources/responses/methods/create), `store: false` |
| DeepSeek | [Chat Completions](https://api-docs.deepseek.com/) |
| GLM | [BigModel API](https://docs.bigmodel.cn/cn/api/introduction) |
| Kimi | [Moonshot Chat Completions](https://platform.moonshot.cn/docs/api/chat) |
| MiniMax | [OpenAI-compatible protocol](https://platform.minimaxi.com/docs/api-reference/text-openai-api) |
| Qwen | [DashScope compatibility mode](https://help.aliyun.com/zh/model-studio/qwen-api-via-openai-chat-completions) |
| Claude | [Messages](https://platform.claude.com/docs/en/api/messages/create) |
| Gemini | [generateContent](https://ai.google.dev/gemini-api/docs/text-generation) |
| OpenRouter | [Chat Completions](https://openrouter.ai/docs/api/api-reference/chat/create-a-chat-completion) · [公开型号与价格](https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties) |
| OpenAI Compatible | 完整 HTTPS Chat Completions URL，不接受 URL 中的账户、密码、查询参数或片段。更换地址后必须重填密钥。 |

The fixed endpoints are listed in [the provider registry](../src/shared.ts). Some services use mainland China endpoints. Match your account region and choose a supported text model. API prices, cache accounting, reasoning, subscription overages and billing units vary. Set limits with the vendor as well. The application displays reported actual costs only for compatible endpoints explicitly returning `usage.actual_cost_usd`. An estimated value never becomes an actual charge.

## 第一个任务 · First task

按 `Ctrl + N`，在输入框里写下目标，例如“为图书馆写一句欢迎词，另写一段周一至周五 9 时至 17 时的开放时间说明。分别交付 welcome.txt 和 hours.txt。”保留「半自主」，先核对两份提案再批准。

若只想为当前任务指定审核模型，在「按角色指定」或「自动组队 → 本轮模型分工」选择 Reviewer 的模型。若希望长期锁定，请使用「团队角色 → Reviewer」。工作角色、负责人和审核员均须存在匹配模型。

「共享文件」只接受已选的 UTF-8 文本。最多 30 个文件，总计 26,000 个字符，单个文件不超过 80,000 字节。文件选择器最多列出 500 份文件。输入路径片段筛选，只剩一个匹配项时可按回车切换勾选。写入范围可限定到 `docs` 一类相对目录。审批时如原文件已变化，请先保存自己的改动，再用新快照重新发起。

目标下方的「共享文件」「半自主」「自动组队」和「运行设置」均在当前页展开，按 Esc 收起。选择「只读」即可限制为答复。任务目标为空时按钮不可用。

- 按钮显示「启动团队」时，点击后立即执行。快捷启动限单个 Codex、Claude 官方套餐或本地 Ollama 连接，无选中文件、已匹配记忆、上轮引用、API 预算、自动写入或跨服务商独立审核。订阅会消耗额度。需要预览时点下方的盾牌。
- 按钮显示「核对并启动」时，先在同一页检查接收方和权限。展开「预览共享内容」核对将发送的文本，点击「确认并运行」才会派发。共享内容已变化时请核对并重新预览。运行中的团队使用同一份输入副本。

**启动团队** starts an eligible single-connection run immediately. **核对并启动** opens an inline review for APIs, multiple connections, shared content or broader permissions. A signed-in subscription may consume quota. File writes in guided mode still need approval.

Open the floating monitor with **悬浮挂件**. Drag its title area, resize with plus/minus, collapse it or pause dispatch. Stop remains available when collapsed. The approval buttons are only in the workspace. Keep the main window minimized while working in another application. Choosing to exit stops active work. An interrupted run only continues after a new confirmation, if an eligible checkpoint exists.

## 团队、搜索与继续工作

- 点击「自动组队」可以限定候选成员，负责人和审核员始终保留。在「任务分工」点击「查看交接」，只看这项工作的消息和用量回执。
- `Ctrl + N` 新建任务，`Ctrl + Enter` 执行当前主按钮。运行时也能先写下一项，编辑区上方可返回查看进度。草稿不会自动派发。
- `Ctrl + K` 打开本项目的任务列表，搜索目标或交付结果并按状态筛选。每页 20 条。用上下键和回车选择，点眼睛原地预览。Esc 依次收起预览、清除筛选、返回。忙碌时查看其他任务会进入只读预览。「待办任务」可查找所有项目的审批和断点。
- 每个项目在当前窗口内可保留一份草稿及上一份备份。切换到设置页仍会保留输入。误点「新任务」时，可在空白编辑区恢复上一份草稿。重新打开草稿需重新设置 API 预算和自动写入权限。窗口退出后草稿清空，跨天运行请使用「暂存」。
- 在文本输入框外按 `Ctrl + B` 折叠或展开侧栏。窄窗口通过左上角菜单导航，侧栏底部可以切换深浅色。
- 运行页面上方显示当前阶段。点「团队」可查看或收起成员与用量。完成后优先打开「交付结果」，可切换阅读视图与原文，复制全部结果或单段代码。
- 从已完成任务点「继续协作」，可预览或移除上次交付的前 5,000 个字符。初始设置为只读、零 API 预算、不共享项目记忆或文件。保留「仅限本地」的选择。新的运行会保存引用文字，即使之后删除来源任务，该引用也会保留。
- 已完成任务的「… → 复用任务」保留原目标和文件选择供重新检查，重置为半自主、零 API 预算并移除旧引用。

Use `Ctrl + N` to start a task and `Ctrl + K` to search goals and deliveries. Preview a result without leaving the active job. The current window holds a draft and a previous draft per project. Closing the app discards unsent drafts. **保存结果** saves the completed answer to the local reports folder.

复用和继续协作默认只勾选上一轮的候选连接，旧记录按已返回的回执恢复。新添加的模型要在确认页显式勾选。如果连接现在不可用，重新选择后再运行。

### 让成员自主协商

新任务保留「自动组队」即可。输入要达成的结果、可用证据和验收方式，无需在任务中填写成员名。负责人分配任务，成员根据未解决的问题选择同事。对方也可以先向第三人核实，再回答原问题。证据足够时不会强制发起问答。

「自动组队 → 自主协商」默认每个子任务和每次审核修订最多 3 轮，可关闭或设为 1 至 4 轮。单个子任务、一次问答、一次独立审核加上规划至少需要 5 次调用。每增加一轮问答需要再留 2 次，重试也占用调用次数。上限不够时优先保留交付和审核。若可选的咨询失败，交接记录会标明“未答复”，提问者可重新选择。指定问答与独立审核仍需要有效回复。

对于“只交付一个文本文件 greeting.txt。”这样的明确目标，授权页会显示「本机核验」。模型只在摘要里提及文件名、内容全为空白或多交文件时，会被退回。写明“写一份不超过 100 字的公示，只交付 meter.txt。”时还会显示长度上限，按 Unicode 码点计数，忽略空白，标点和数字计入长度。草稿超限会交还负责人修订，修订后仍需独立审核。本机与审核员各最多要求两次修订，合计最多三次，仍受原调用次数和 API 预算限制。如果没有看到长度上限（例如限制只针对某段、涉及多个文件或指定了子目录），请在审批时自行核实字数。

### 看懂成员和消息

挂件「协作」把执行中的成员排在前面。提问、转询、追问、答复和交付都带方向。点击顶部最新交接，或打开「交接」选择全部、单个子任务或审核与修订。系统只列出实际发生的事件。

- 点成员查看真实往来。「消息」按最新在前排列。点一条消息在主窗定位原文，点引用回到所答的问题。点模型名查看调用回执。
- 拖动标题栏移动，用加减按钮缩放。折叠后仍可暂停、恢复、暂存和终止。点眼睛隐藏任务与消息正文，成员名、模型和统计仍可见。
- 暂停阻止继续派发，已发出的请求仍可能产生用量。紧急停止会取消在途请求，阻止写入项目。
- 从「自动组队 → 指定范围」选择至少两人。开启「每位选中成员都要有任务」后，负责人漏派会被拦截。「指定一次成员问答」同时启用全员参与。选择提问人和答复人后，前者会在首个子任务中提问，再用后者的回复起草。默认模式允许成员在需要时自行提问。
- 全员参与最多选 6 位工作成员。两人加规划、问答和审核至少需要 6 次调用。建议为重试、冲突和修订预留余量。调用上限为 40 次，每次请求可在「运行设置」选择 4、10 或 20 分钟超时。

### 项目记忆的范围

新任务默认使用「智能匹配」。系统先保留项目笔记和允许自动共享的约束，再按目标和选中的文件名在本地检索，最多补充 6 条记忆。把 `PV = 光伏` 或 `地源热泵（GSHP）` 保存成术语，之后用任一侧的词就能查到另一侧。匹配基于词语和显式别名，不调用远端模型。英文缩写、版本号和有编号的对象会尽量区分。相近意思可能漏选，通用词也可能误选。点击「记忆」核对建议和匹配理由，直接修改勾选会切到手动选择。

「项目记忆」保留旧版项目笔记，可新增、搜索和编辑事实、术语、决策与约束。每个项目最多 60 个条目，包含已归档项。按需共享的条目默认不勾选。归档后不能选入任务，可以恢复或确认删除。删除条目不清除历史任务，也不能撤回已经发出的请求。

审核员的建议要在交付完成后手动采纳，默认勾选「新任务默认不共享」。点击「来自审核」打开尚未删除的来源任务。编辑后会标注来源已修订。任务输入框下方的「记忆」可以逐条选择、清空或恢复默认。项目笔记加选中的条目合计最多 10,000 字符，确认页可展开全文。不要在项目记忆里保存密钥。

### 隔日继续与中断恢复

要在今天收工，点主窗或挂件上的「暂存」。等待在途请求结束并显示「已暂存」后再退出，若需立即取消可用紧急停止。挂件上的「查看」会带回主窗口。

1. 重新打开应用，点侧栏「待办任务」。列表包含所有项目的暂存、中断、可恢复的失败或停止任务，以及待批准的提案。选中一条，查看停在哪里、已保存的回复和剩余次数。有可用的已验证步骤时会显示「从断点继续」或阻止续跑的原因。审批中的任务仍需直接处理审批。
2. 点「从断点继续」，预览已确认的内容、原有连接、历史交接和保存的文件草稿。智能匹配的记忆范围已固定，后来新增的记录不会加入这次续跑。未完成的步骤可能需要重发。中断前已经派发但没收到回执的请求可能已消耗用量。
3. 点击「确认续跑」。已经验证并匹配的回复可以复用。原调用次数、用量和预算继续累计。文件改动始终需要重新审批。
4. 如果任务只是用完了调用次数，且仍有可复用步骤，可以点「追加授权」，选择额外次数并核对新的总数，原 API 金额预算保持不变。取消不会发出调用。总上限始终为 40 次。
5. 输入、角色或连接设置发生变化，已达到 40 次，或付费调用没有可用的费用或完整用量证据时，系统可能拒绝续跑。请先检查文件和服务商账单。可用「复用任务」重新核对范围，另开一轮。

The team chooses when and whom to ask. The monitor's **交接** tab follows actual handoffs. To finish on another day, press **暂存** and wait for **已暂存**. Reopen **待办任务**, inspect the saved context and confirm recovery. If an input or a connection changed, restore it or start a separate task with a new preview. No provider request is replayed merely by opening a run.

### 混合团队示例

1. 在「模型连接」添加已安装的 Ollama 模型，同时保留能检测到 ChatGPT 的 Codex 连接。让这两条连接具备对应角色需要的能力。
2. 新建任务，点击「自动组队 → 指定范围」，只保留 Developer。在「本轮模型分工」将 Team Leader 和 Developer 指派给 Ollama，将 Reviewer 指派给 Codex。勾选「跨服务商独立审核」后，应用会说明保留给审核的连接组。指定模型不可用时，相应角色不会交由其他连接处理。
3. 给出一个文本目标，在授权页核对三名成员和两条连接。此组合会把相关项目内容和本地草稿交给外部审核，只有允许外发的项目才适用。需要完全本地处理时请移除外部指派，勾选「仅限本地」。
4. 在「用量」展开任一行查看渠道、时间、路由和回执。并行时长只计算有起止记录的重叠区间。订阅用量与 API 费用分开显示。

独立审核按接入渠道分组，无法证明模型的训练来源。Codex 和 OpenAI API 属于一组，Claude Code 与 Claude API 同组，Kimi Code 与 Kimi 同组，ZCode 与 GLM 同组，所有本地 Ollama 连接同组。自定义网关不参加独立审核。若需要另一家审核，请明确给 Reviewer 指派相应模型。只有两组渠道时，可以使用其中一组做问答与起草，另一组专职复核。

### 核对与导出

- 等待审批时，检查「文件变更」中每一项。多份文件可按路径跳转，展开或收起全部差异。拒绝前可点「继续核对」返回。出现同名冲突或原文件已变化时，先保存外部编辑，再用当前文件重新发起。审批不会强制覆盖这些变化。
- 写入后，应用会回读文件并核对。点「核对现状」可以重新比对，操作本身不写入任何项目文件。
- 「保存结果」只保存已完成任务的原始答复，保存后可打开所在目录。应用会再次检查敏感内容，在本地报告目录创建独立的 UTF-8 文本文件并回读验证。删除任务不会移除已经保存的结果。
- 任务停止运行后点击「导出报告」。默认只含协作统计和调用明细。可选任务目标、审核答复、成员交接、文件名和模型名称。请检查预览再分享。保存的 UTF-8 文本位于 `%LOCALAPPDATA%\OmniTeam\data\reports`，删除任务不会移除报告。报告中写入时的结论不能代替重新核对。

## Troubleshooting

| 现象 | 处理 |
| --- | --- |
| 模型不可用 | 在「模型连接」重新检测，检查路径、认证、能力标签或角色锁定。连续失败会暂时冷却。 |
| 登录后提示本地目录无法写入或错误 5 | 退出程序，在当前用户的默认目录安装，从开始菜单打开，点击「重新检测」。如果应用数据目录可写，但 Codex 仍受限，可以点「独立登录」。保留原有文件权限和沙箱设置。 |
| DeepSeek 已保存但不能启动 | 确认启用连接、单价已匹配，并关闭「仅限本地」。在工作台选中所需型号并填写正数预算。若指定模型已移除，请重新选择。 |
| 显示「预算不足」或 HTTP 402 | 应用预算不足时可提高本轮限额或选低价型号。HTTP 402 来自服务商，请检查[账户余额与计费权限](https://api-docs.deepseek.com/zh-cn/quick_start/error_codes/)。提高应用预算无法给服务商账户充值。 |
| 安装时提示无法写入 | 核对安装包 SHA-256，确认当前用户有权安装到默认目录。受管理的设备请联系管理员。便携 ZIP 需完整解压到允许执行程序的位置。 |
| 试运行通过后任务仍失败 | 检查订阅限制、模型可用性、代理与角色能力。试运行只验证一次调用。 |
| 没有可用路由 | 确认本轮勾选、模型技能、API 预算、调用次数和上下文大小。预算不足以预留完整响应时，本轮不派发。 |
| WebView2 无法启动 | 从微软安装或修复 Evergreen Runtime，检查本地数据目录是否可写。 |
| Ollama 未列出模型 | 确认守护进程监听设置中选定的本机端口，已拉取本地模型，且没有指向远程模型。 |
| 想迁移或卸载 | 先关闭程序并备份项目。卸载程序保留数据。Windows 加密密钥通常绑定当前用户，迁移后应重新配置。 |

Windows data lives in `%LOCALAPPDATA%\OmniTeam\data`. The `projects` folder contains projects created in the app. `workspaces` contains private drafts. `omniteam.db` contains local settings and history. Existing external project folders stay in their original locations. Deleting a task removes its local record and private snapshot, leaving delivered files intact.
