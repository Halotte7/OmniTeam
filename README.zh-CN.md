# OmniTeam

**Your AI Workforce. One Team, Multiple Minds.**

[English](README.md) · [Windows 下载](https://github.com/Halotte7/OmniTeam/releases) · [看 0.6 上手演示](docs/media/quick-start.mp4) · [多轮协商实录](docs/media/OmniTeam-demo.mp4) · [安装配置](docs/INSTALL.md) · [架构说明](docs/ARCHITECTURE.md)

给出目标，选定团队能读取的文件和能使用的模型，OmniTeam 就会在桌面上组织一次协作。负责人拆解任务，成员并行起草、交换结果，审核员检查合并稿。你可以跟踪每次交接，在文件进入项目之前逐行核对差异。

![Windows 实测，工作台和悬浮挂件显示同一次运行的成员与交接记录](docs/media/coordination.png)

## 第一次使用

1. 下载 [Windows x64 安装包](https://github.com/Halotte7/OmniTeam/releases/download/v0.6.0/OmniTeam-0.6.0-Setup-x64.exe)，建议使用默认的当前用户目录。也可以将 [便携 ZIP](https://github.com/Halotte7/OmniTeam/releases/download/v0.6.0/OmniTeam-0.6.0-Windows-x64.zip) 完整解压。先核对 SHA‑256。预览版尚未做代码签名。运行 `OmniTeam.exe`，系统需要 [WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。
2. **ChatGPT 订阅**可直接复用本机 [Codex 官方登录](https://developers.openai.com/codex/auth/)。在空白项目里写下目标，例如“请为图书馆写一句欢迎词”。只用一个已登录的 Codex、没有共享内容时，点「启动团队」即可。订阅会消耗套餐用量，页面不要求输入单价或 API 预算。
3. **使用 API** 时，点「模型连接 → 添加模型」，直接搜 `DeepSeek`、`通义千问` 或 `4o mini`。选中型号后核对服务商和自动匹配的价格，再输入密钥。本轮选好预算后再确认执行。也可选择「本地」，自动查找已安装的 Ollama 模型。
4. 选择「共享文件」或「半自主」，直接在任务下方调整。共享文件、记忆、多个候选模型或付费 API 都会展开核对区。打开「悬浮挂件」查看分工，在「文件变更」核对完整提案并批准或拒绝。

**双击即可启动**。安装包内置运行时，已登录 ChatGPT 的官方 Codex CLI 会被自动识别。首次使用可在「模型连接」里完成登录，再选择「试运行」发起一次真实订阅验证。点击「查询额度」可查看官方返回的用量窗口。如果 Codex 登录目录受限，先使用默认安装位置。仍受限时可选择独立登录。[查看常见问题](docs/INSTALL.md#troubleshooting)

## 从模型搜索到启动任务

![在 Windows 上选择 DeepSeek 后自动填入输入和输出价格](docs/media/model-pricing.png)

[价格来源与边界](docs/PRICING.md) · [小数输入](docs/media/model-decimal.png) · [任务工作台](docs/media/quick-workspace.png) · [订阅实测结果](docs/media/quick-result.png)

内置 8 家服务的 71 个型号。联网目录可补充缺价的型号，无法核对的连接可以先保存，暂不分配任务。使用自定义报价时可以直接输入 `0.035`。旧版价格保留，可从「核对价格」比较并采用目录价。

## 给出目标之后，团队怎么协作？

在新项目里选「核对争议」，保留「自动组队」。原始电表是 1875 Wh，旧汇总误写成 1875 kWh，草稿又先舍入再计费。交付一份不超过 100 字的 `meter.txt` 公示，授权页会显示「本机核验」。单价为每千瓦时 1.20 元，按未舍入的电量计费，正确结果应为展示 **1.88 kWh**、收费 **2.25 元**。证据充分时可以直接交付，存在分歧时再协商。

| 0.6 版 | 你能看到和控制的内容 |
| --- | --- |
| 谁决定找谁讨论？ | 成员根据职责和争议自行选择提问对象，可追问、转询第三人，负责人修订时也能再核实。每个子任务和每次修订默认最多 3 轮，在「本轮团队」可设为 0–4 轮。每轮多用 2 次调用，计入总上限。 |
| 对方没能作答怎么办？ | 逐字复述原题的答复无法通过校验。可选咨询未收到有效答复时，系统标明“未答复”，由提问者决定改问别人或说明限制。审核员会看到相关证据和缺口。 |
| 会带上哪些记忆？ | 「智能匹配」保留项目笔记和常用约束，再按目标、所选文件名以及 `PV = 光伏` 等项目别名匹配至多 6 条记忆。本机完成检索，可逐条查看依据、改选和预览正文。 |
| 怎么追踪交接？ | 挂件显示谁在工作、谁等谁。点「交接」查看整个团队、单项任务或审核修订，点「消息」按成员筛选。点开原文可回到上一个问题，点模型名可看调用回执。 |
| 如何第二天继续？ | 点「暂存」，等状态变为「已暂存」再关机。团队会停止新派发并收齐在途回复。下次打开「待办任务」，跨项目找到原任务，核对授权后「确认续跑」。已验证的步骤会复用，文件仍需手动批准。 |

[记忆匹配](docs/media/recall.png) · [悬浮挂件](docs/media/relay.png) · [交接过程](docs/media/handoffs.png) · [隔日恢复](docs/media/resume.png) · [实测记录](docs/VALIDATION.md)

<details>
<summary>展开实机动图，跟随挂件看两轮问答和审批（19 秒）</summary>

![本地 Qwen 起草，审核退回后，负责人先问研究员，再问分析员，最后送回复核](docs/media/handoff.gif)

[逐条查看 10 条消息和 9 份回执](docs/media/autonomy-receipts.json) · [对照只给目标的运行](docs/media/goal-only-receipts.json) · [查看模型切换与重试](docs/media/reviewed-team-receipts.json) · [只给目标的混合团队](docs/media/direct-team-receipts.json)

</details>

## 桌面操作

- **任务就地调整**　`Ctrl + N` 新建，`Ctrl + Enter` 执行当前主按钮。切到连接管理再返回仍保留草稿。误点新建可恢复上一份草稿，重新选择预算和自动写入权限。
- **按任务组队**。点击「本轮团队」限定可参与的成员。在「任务分工」里查看每项工作的依赖、耗时和回执，点进对应的交接记录。
- **接续工作**。用 `Ctrl + K` 搜索项目内的任务目标或交付结果。选中已完成的任务后点击「继续协作」，下一轮可引用上次的审核结果，默认不带文件、项目记忆或 API 预算。
- **深浅色界面**。导航栏底部可以切换主题。窗口变窄时，侧边栏收起，任务输入、模型和权限保持在一处。

往期实测 · [新建任务](docs/media/workspace.png) · [任务分工](docs/media/plan.png) · [桌面挂件](docs/media/monitor.png) · [审批差异](docs/media/approval.png) · [真实回执](docs/media/codex-receipts.json)

## 工作方式

- **动态组队**。内置负责人、架构师、研究员、开发者、分析师、设计师、审核员。职责可调整，可添加角色，也能为每个角色指定模型。
- **模型路由**。目录为常用型号预设 L1–L3 等级，可在高级设置调整等级和职责。系统结合任务难度、历史成功率、延迟、成本和可用性选择模型。失败时可重试或更换本轮授权的候选连接。
- **真实交接**。负责人生成有依赖关系的计划。独立任务并行执行，有依赖的任务接收上游报告和草稿。同名文件有不同方案时进入仲裁，审核员最多要求两轮修订。若明确限定单个文本文件的字数，授权页会标明可本机核验的限制。两类修订合计最多三轮。仍可在高级选项里指定一次成员问答。
- **跨服务商独立审核**。可为审核员保留一个已知服务商组，其他角色及其重试不会进入该组。OpenAI 和 Codex 属于同组，所有本机 Ollama 连接同属另一组。自定义网关不参与该模式。
- **项目隔离**。仅共享你选中的 UTF-8 文本和授权的项目记忆。私有 Git 仓库保存快照和工作树分支，原项目的暂存区保持不变。默认写入前审批。全自主模式仅允许自动投递低风险的新文本，覆盖、代码和配置仍需确认。
- **实时监控**。独立悬浮挂件可置顶、拖动、缩放、折叠。暂停会停止新派发，已发出的请求仍可能产生用量。紧急停止会取消在途请求并阻止投递文件。
- **费用透明**。调用次数设硬上限，API 预算根据单价和回执估算。实际费用和订阅余额缺少可靠数据时显示「未知」。最终费用以厂商账单为准。

| 连接 | 接入方式 | 验证范围 |
| --- | --- | --- |
| Codex CLI | 官方 ChatGPT 登录，只读临时执行 | 直接启动正式版 EXE 完成订阅试运行、额度查询、并行任务和审批写入 |
| Ollama | 回环地址、本地模型、JSON 结构约束 | Qwen2.5 1.5B 已在 Windows 原生桌面实测，也完成了与 Codex 的跨模型交接 |
| OpenAI、DeepSeek、GLM、Kimi、MiniMax、Qwen、Claude、Gemini、OpenRouter | 独立 HTTP 适配器，支持自定义兼容 HTTPS 地址 | 实测读取 OpenRouter 和 Models.dev 公开目录。厂商账号列表与推理用接口契约测试，未使用付费密钥 |
| Kimi Code、Zcode | 实验性官方 CLI 接入，需自行确认套餐与扩展权限 | Kimi Code 2.9.1 和 ZCode CLI 0.18.0 已用本地测试服务验证无工具请求，未验证真实套餐 |
| Claude Code | 独立的官方套餐登录通道和 API Key 通道，限制工具和扩展 | 已测 CLI 参数和未登录拦截，未使用真实套餐或付费密钥 |

[验证记录](docs/VALIDATION.md) 包含成功样例、明确拦下的错误和当前限制。各角色使用独立模型调用，默认可以共享同一底层模型。若要固定审核员的默认模型，可在「团队角色」中长期锁定。

## 源码运行

在 Windows x64 上准备 Node.js 24、Git、WebView2 和 .NET Framework 4.x 的 C# 编译器。在仓库根目录运行以下命令。

```powershell
npm ci
npm test
npm start
```

`npm run smoke` 构建测试版并使用隔离服务验证双窗口。`npm run verify:connections` 和 `npm run verify:quick-start` 验证模型设置和快捷启动。还可运行 `npm run verify:monitor`、`npm run verify:workflow`、`npm run verify:continuity`、`npm run verify:restart` 和 `npm run verify:soak` 检查挂件、记忆、中断恢复和满负载调度，无需模型凭据。`npm run dist` 在 `release/` 生成安装包、便携 ZIP 和校验值。第一次 Windows 构建会下载已固定校验值的 Node.js 和 WebView2 SDK。其他平台可从源码试用实验性 Electron 入口。

[安装与配置](docs/INSTALL.md) · [架构](docs/ARCHITECTURE.md) · [安全边界](SECURITY.md) · [参与贡献](CONTRIBUTING.md) · [MIT 许可证](LICENSE)

**OmniTeam — One Human. One Team. Multiple Minds.**
