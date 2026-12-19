# 安装与配置 · Installation

[中文首页](../README.zh-CN.md) · [English overview](../README.md) · [安全边界](../SECURITY.md)

## Windows x64

推荐使用更新后的 Windows 11 x64，已验证环境为 Windows 11。安装程序允许 Windows 10 及以上版本。应用依赖当前用户可用的 [.NET Framework](https://dotnet.microsoft.com/download/dotnet-framework) 和 [Microsoft Edge WebView2 Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)。如希望保存 Git 历史，请安装 [Git for Windows](https://git-scm.com/download/win)。没有 Git 时，每份稿件保存在独立目录。

1. 从 [GitHub Releases](https://github.com/Halotte7/OmniTeam/releases) 获取一个 Windows 构建和 `SHA256SUMS.txt`。预览版未签名。使用 PowerShell 核对文件，结果应与同版本清单一致。若不一致请不要运行。
2. 运行 `OmniTeam-0.1.0-Setup-x64.exe`，默认安装在 `%LOCALAPPDATA%\Programs\OmniTeam`。也可以将 `OmniTeam-0.1.0-Windows-x64.zip` **整个目录**解压到可写位置。不能单独复制主程序。
3. 运行 `OmniTeam.exe`。已内置 Node.js 运行时。需要用本机 Node.js 时，关闭应用后双击 `OmniTeam-Node.cmd`，要求 PATH 中有 Node.js 24 或更高版本。保留最小化的控制台，关闭工作台即可退出。
4. 首次进入时打开「模型连接」。只配置你愿意分享内容的服务。不需要账户的本地方案见下文。

```powershell
Get-FileHash -Algorithm SHA256 .\OmniTeam-0.1.0-Setup-x64.exe
Get-FileHash -Algorithm SHA256 .\OmniTeam-0.1.0-Windows-x64.zip
```

The installer and ZIP share the same per-user data. The portable ZIP refers to the program files. It still saves data under Local AppData. The installer supports `/STANDALONE=1` to skip the uninstall registry entry and shortcuts, while retaining an uninstaller inside the chosen folder. This mode has been tested in an isolated directory. Standard registration and Start menu creation need verification in an unrestricted user session.

## 选择连接 · Providers

### Codex CLI / ChatGPT

按 [Codex CLI 官方说明](https://developers.openai.com/codex/cli/) 安装。选择「模型连接 → Codex CLI → 官方登录」，或在终端执行以下命令，在官方界面选择 ChatGPT。只有状态显示 ChatGPT 登录后，这个订阅连接才参与路由。

```powershell
codex --version
codex login
codex login status
```

Windows 下自动查找 PATH 中的 `codex.exe`，并尝试解析官方 npm 包附带的原生程序。可以在「编辑」中明确填写官方可执行文件的完整路径。模型 ID 留空时由 CLI 决定。已使用 API Key 登录的 CLI 不会被计入订阅。按量付费请另建 OpenAI API 连接。

OmniTeam uses [official authentication](https://developers.openai.com/codex/auth/) and [non-interactive execution](https://developers.openai.com/codex/noninteractive/). It checks the login method before each call, passes the prompt over stdin and reads the final JSONL message and usage. No browser cookies or CLI login tokens are imported. Managed workspaces may restrict execution or model choices.

### Claude Code

安装未修改的 [官方 Claude Code](https://code.claude.com/docs/en/quickstart)。在添加模型时选择所需通道。

- 「订阅 CLI → Claude Code」使用 `claude auth login` 和 `claude auth status`。要求当前版本支持 `--safe-mode`、`--restricted` 和结构化的认证状态。应用只接受能确认的一方 Claude 套餐，会拒绝 API Key、外部令牌、第三方网关和未知状态。子进程不继承 API 密钥。若账户开启了额外付费额度，请先检查厂商的消费设置。
- 「API → Claude Code (API)」要求单独设置 API Key、模型 ID、价格和预算。自动执行使用 `--bare`。直接使用 Messages 接口可选「API → Claude」。

Anthropic describes plan usage for [programmatic calls](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan), [authentication](https://code.claude.com/docs/en/authentication), [supported CLI flags](https://code.claude.com/docs/en/cli-reference) and [conditions for products using Claude Code](https://code.claude.com/docs/en/legal-and-compliance). Check current eligibility and organizational policy. OmniTeam ships no vendor CLI, accounts or shared usage.

### Kimi Code / Zcode

均为实验性适配器。先在各自官方工具完成订阅登录，检查计费方式和本机扩展。运行时须单独确认。本应用没有稳定接口核实两者实际使用的套餐，无法限制它们在外部配置中的额外支出。若无法确认，请勿选用。

[Kimi Code](https://moonshotai.github.io/kimi-code/en/reference/kimi-command) 使用无工具、无子代理的[自定义角色](https://moonshotai.github.io/kimi-code/en/customization/agents.html)。[Zcode](https://github.com/zai-org/ZCode/blob/main/apps/zcode-cli/docs/usage/02-cli-reference.md) 显式指定计划模式和工具限制，按官方 CLI 配置选择模型。两者均在临时目录运行。新版 Kimi Code 优先使用标准输入，旧版 Kimi Code 和 Zcode 的提示词可能出现在本机进程参数中。不要用于敏感材料，CLI 的模式也不能代替操作系统沙箱。

### Ollama · Local only

安装 [Ollama for Windows](https://docs.ollama.com/windows)。需要严格离线时，在启动 Ollama 前按照[官方 FAQ](https://docs.ollama.com/faq) 设置 `OLLAMA_NO_CLOUD=1` 并重启 Ollama。首次获取模型需要联网，或使用已有模型。

```powershell
ollama pull qwen2.5:1.5b
ollama list
```

在「模型连接 → 添加模型」选择 Ollama，点击「读取本地模型」选择已下载的模型。系统默认使用 `127.0.0.1:11434`，可以为每个连接单独选择 1024 至 65535 范围内的本机端口，发送任务前通过 `/api/show` 检查元数据，阻止标有 cloud 或返回远程来源的模型。只用本地模型时请在确认页勾选「仅限本地」，调度器也会拒绝混入任何外部通道。**API 预算为零仍可使用已授权的订阅 CLI**。

This example is a compact test model. Use a model with sufficient context and instruction-following ability for your project. Ollama must support [structured outputs](https://docs.ollama.com/capabilities/structured-outputs). The host daemon and local model files are part of your trust boundary. See [Ollama cloud](https://docs.ollama.com/cloud).

### API

选择「模型连接 → 添加模型」，录入对应区域的模型 ID、API Key、输入和输出单价。单价单位为每百万 Token 的美元数。非美元价格需先换算，建议按较高档单价估算。密钥保存在当前用户的系统加密存储中，重新检测只检查密钥是否存在。运行前在「运行限制」设置正数预算，确认本轮候选模型和调用次数。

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
| OpenAI Compatible | 完整 HTTPS Chat Completions URL，不接受 URL 中的账户、密码、查询参数或片段。更换地址后必须重填密钥。 |

The fixed endpoints are listed in [the provider registry](../src/shared.ts). Some services use mainland China endpoints. Match your account region and choose a supported text model. API prices, cache accounting, reasoning, subscription overages and billing units vary. Set limits with the vendor as well. The application displays reported actual costs only for compatible endpoints explicitly returning `usage.actual_cost_usd`. An estimated value never becomes an actual charge.

## 第一个任务 · First task

在项目菜单新建空目录，点「并行创作」。示例请求分别生成图书馆欢迎语和开放时间，便于独立核对两份稿件。若要用不同模型审核，先在「团队角色 → Reviewer」指定一条有审核能力的连接，并确保确认页已选中它。工作角色、负责人和审核员均须存在匹配模型。

「共享文件」只接受已选的 UTF-8 文本。最多 30 个文件，总计 26,000 个字符，单个文件不超过 80,000 字节。文件选择器最多列出 500 份文件。写入范围可限定到 `docs` 一类相对目录。审批时如原文件已变化，请先保存自己的改动，再用新快照重新发起。

Open the floating monitor with **悬浮挂件**. Drag its title area, resize with plus/minus, collapse it or pause dispatch. Stop remains available when collapsed. The approval buttons are only in the workspace. Keep the main window minimized while working in another application. Closing the native workspace stops active work. Interrupted runs are not replayed.

## Troubleshooting

| 现象 | 处理 |
| --- | --- |
| 模型不可用 | 在「模型连接」重新检测，检查路径、认证、能力标签或角色锁定。连续失败会暂时冷却。 |
| Codex 能登录，调用提示本地目录无权访问 | 先在普通终端检查官方 CLI 可否正常运行。退出程序，使用 `OmniTeam-Node.cmd` 或源码 `npm start`。不要修改凭据目录权限或关闭沙箱。 |
| 没有可用路由 | 确认本轮勾选、模型技能、API 预算、调用次数和上下文大小。预算不足以预留完整响应时，本轮不派发。 |
| WebView2 无法启动 | 从微软安装或修复 Evergreen Runtime，检查本地数据目录是否可写。 |
| Ollama 未列出模型 | 确认守护进程监听设置中选定的本机端口，已拉取本地模型，且没有指向远程模型。 |
| 想迁移或卸载 | 先关闭程序并备份项目。卸载程序保留数据。Windows 加密密钥通常绑定当前用户，迁移后应重新配置。 |

Windows data lives in `%LOCALAPPDATA%\OmniTeam\data`. The `projects` folder contains projects created in the app. `workspaces` contains private drafts. `omniteam.db` contains local settings and history. Existing external project folders stay in their original locations. Deleting a task removes its local record and private snapshot, leaving delivered files intact.
