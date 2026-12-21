# 模型搜索与价格 · Model search and pricing

## 快速使用

在「模型连接 → 添加模型 → API」中，先在搜索框输入型号或厂商，再选择结果。比如输入 `4o mini` 或 `通义千问`。首次录入密钥前，搜索可以切换到别的直连服务商。已有密钥时，搜索限定在当前服务商，切换厂商会清空密钥输入。模型名称可模糊搜索，价格只按**服务商和完整模型 ID** 匹配。

- **有价格**　系统带出输入和输出单价。展开来源可以看日期、折算依据和已知的长上下文档位。能力等级和职责可以在高级设置中修改。
- **没有价格**　默认可联网补充公开目录。可关闭自动查询，偏好留在本机。若暂时没有报价，仍可保存密钥和型号。这类连接不会参与任务。
- **有专属折扣**　点「修改」再输入两项正数。单位是美元 / 百万 Token。支持 `0.035`、`.0095` 和全角小数。暂时输入 `0.` 时保留文本，补齐后再保存。手动报价按单一档位计算。
- **旧版已存价格**　升级保留原值。看见「与目录价不同」时，点「核对价格」比较再选择。「应用目录价」只修改当前草稿，保存后才生效。
- **账号能用哪些模型**　可选「读取账号模型」，密钥只发往当前指定的服务。列表里优先展示带「账号」标记的型号。目录只是参考，账号可见也不能保证当前协议、权限、地区和余额支持推理。
- **订阅或本地**　选择「订阅」使用官方 CLI，「本地」会在本机端口搜索 Ollama 模型。两者均无单价输入项。订阅仍可能消耗额度，缺少官方数据时显示未知。

![输入低于一美元的自定义价格](media/model-decimal.png)

## 多型号与预算 · Shared limits

- 选择同一服务的多个 HTTP API 型号后，一次保存。每个型号分别匹配单价和能力等级。使用「同密钥添加型号」时，服务商和完整地址必须一致。每条连接有独立的加密记录，修改或删除其中一条不会自动更新其他记录。轮换密钥时请逐条核对。Claude Code 的 API 模式使用独立 CLI 连接。
- [DeepSeek 官方定价](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)将旧的 `deepseek-v4-flash` 和当前 `deepseek-flash` 指向相同服务。应用保留已存的原始 ID，多选时将它们合并为一个选项。Pro 是单独的型号。账号列表由用户主动请求，参见[列出模型](https://api-docs.deepseek.com/zh-cn/api/list-models/)。
- 任务预算与厂商余额相互独立。空白和零都阻止 API 调度。启动前可调整正数金额，并核对接收共享内容的候选模型。首步预留基于同一份规划请求，后续依据实际派工、上下文和剩余金额重算。预算由全队共享，并行调用会等待其他请求释放临时占用的额度。
- DeepSeek 输入按未命中缓存估算，缓存命中 Token 另记。兼容旧格式的回执可使用 `prompt_cache_hit_tokens`。结构化任务指定 [JSON 输出](https://api-docs.deepseek.com/zh-cn/guides/json_mode/)，仍需通过协议、路径和权限校验。厂商未返回实际美元账单时，费用仍按估算显示。
- A single saved credential can cover several models at exactly one HTTP destination. Each profile keeps its own price and tier. Replacing a key on one profile leaves the other encrypted copies unchanged. For a key rotation, update each copy. An HTTP 401 or 402 can disable siblings sharing that stored credential for the rest of the run. A missing or restricted model may still fall back to an authorized sibling.

## 价格来源 · Sources

[内置快照](../src/core/catalog.ts)在 2026-12-21 核对了 8 家的 71 个模型 ID（含兼容旧名）。Claude Code 的独立 API 模式复用 Claude 目录，订阅模式独立处理。这里只列常用的文本请求。可用性、促销、缓存、地域、推理和额外工具费用都可能变化。

| 服务 / Provider | 数量 | 数据口径 / Reference |
| --- | ---: | --- |
| OpenAI | 24 | [Standard pricing](https://developers.openai.com/api/docs/pricing) · [GPT-5 mini](https://developers.openai.com/api/docs/models/gpt-5-mini) · [GPT-5 nano](https://developers.openai.com/api/docs/models/gpt-5-nano) · [GPT-4.1 nano](https://developers.openai.com/api/docs/models/gpt-4.1-nano) |
| Claude | 12 | [Anthropic pricing](https://platform.claude.com/docs/en/about-claude/pricing) |
| Qwen | 11 | [中国内地标准价格](https://help.aliyun.com/zh/model-studio/model-pricing)，不同思考模式取较高档估算 |
| GLM | 10 | [智谱价格](https://docs.bigmodel.cn/cn/guide/start/pricing) |
| Gemini | 5 | [Paid text pricing](https://ai.google.dev/gemini-api/docs/pricing) |
| DeepSeek | 3 个 ID，2 个型号 | [高峰时段、未命中缓存](https://api-docs.deepseek.com/quick_start/pricing/) |
| MiniMax | 3 | [中国区价格](https://platform.minimax.cn/docs/pricing/overview) |
| Kimi | 3 | [Models.dev](https://github.com/anomalyco/models.dev) 的 `moonshotai-cn` 社区参考值。请结合 [Kimi 的价格页](https://platform.kimi.com/docs/pricing/chat) 核对，未标成厂商官方价 |

人民币条目使用 [ECB 日参考汇率](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml) 在 2026-12-18 的快照。1 欧元折 7.1757 元和 1.0704 美元。每百万 Token 的美元参考价取人民币单价乘以 1.0704 / 7.1757 后向上取到六位小数。转换不包含银行手续费。目录标明阶梯时，按输入 Token 所在区间为本次请求匹配输入及输出价。

## Lookup boundaries

The editor can search the bundled snapshot offline. Before a key is entered it can suggest another direct vendor. Selecting a suggestion changes the destination visibly. Pricing requires an exact provider and model ID. A custom HTTPS gateway may charge different rates for the same name, so it always needs its own quote.

- **Public catalog**  Automatic lookup is enabled by default for missing prices in the API editor. Turn it off to stay offline. OpenRouter can download its public model list when selected. A manual refresh can still be requested. Only the public list URL is requested. No key, model query, task, project content or user credentials are included. Network metadata is visible to the catalog host.
- **Source precedence**  A bundled official quote takes precedence over community data. Other direct providers use a region-matched subset of [Models.dev](https://models.dev/api.json) for missing prices. Community data is a reference, with the lookup date shown. The [upstream license](LICENSE-models.dev.txt) accompanies this repository and the Windows binaries. [OpenRouter](https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties) lists per-token decimal strings. The adapter shifts by six decimal places and filters out non-text models and entries with per-request charges. Free routes require explicit metadata. Even a free API route requires positive budget consent.
- **Account listing**  During setup, only the explicit account button sends a key to a vendor, for example to [OpenAI’s Models endpoint](https://developers.openai.com/api/reference/resources/models/methods/list/). On a custom HTTPS service the path must end in `/chat/completions`. The client changes that suffix to `/models` on that origin. The [discovery adapter](../src/providers/discovery.ts) rejects redirects, bounds response size and pagination, and returns filtered IDs. Some compatible providers may not implement listing. A missing or unauthorized list does not prevent manual selection.
- **Budget**  Both prices and the per-run spending limit accept sub-dollar decimals. Paid API routing starts off. Each attempt reserves the estimated input and up to 4,096 output tokens. The engine deducts a reported USD receipt where supported, followed by a token-based estimate or the reservation if required counts are missing. A local budget cannot guarantee a vendor bill. Only an explicit `usage.actual_cost_usd` on the custom compatible adapter is currently shown as reported API cost. Subscription activity and local calls remain separate. Check vendor limits, tiers and overage policies before starting.

## 验证 · Verification

`npm run verify:connections` exercises the native form on a fresh test profile after `npm run smoke`. It uses synthetic credentials and a temporary Ollama listing. Add `-- --public` to check the two public catalogs without sending an account key. [Validation notes](VALIDATION.md) distinguish those requests from authenticated account-list tests and real model execution.
