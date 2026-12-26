# ProviderList 与聊天模型

## 目录优先级

Web Host 的个人 BYOK、管理后台 LLM 预设和桌面个人模型共用以下策略。

1. 打开编辑器时通过能力预览读取 Core 内存目录。聚焦模型输入框可直接选择供应项 ID，无需密钥。账号是否有权限仍以供应商为准。
2. 点击「获取列表」才经原有凭据校验和 Provider 传输访问当前配置的模型接口。返回非空时整份替换，不拼接离线项。空响应或失败显示提示，有上一次成功结果时保留，否则展示离线项。允许手填 ID。
3. 官方结果仅在当前编辑上下文有效。切换编辑对象、厂商、接口地址、协议或凭据时清空并丢弃旧请求结果。官方结果不写公共缓存。
4. 本策略只涉及聊天模型。生图、语音、向量、重排等沿用各自目录，云端路由的可选模型由服务端授权。

## 数据来源和更新

- 随包 seed.ts 来自 ProviderList 的 data/providers 下各市场 offerings 中 active 且 model_ref 指向 chat 的记录。更新随包快照时用该引用读取 data/models 下对应 TOML，投影为 catalog.ts 的 Entry，只收录供应项 ID、引用、上限、输入模态和能力，不复制价格和密钥。供应项 API 限制优先于规范模型限制。
- Web Host 主入口（日志目录）和桌面主进程（应用数据目录）启动时读 providerlist-v1.json，缓存缺失或损坏时使用随包数据。桌面独立 Agent 只读并监听主进程缓存，不重复请求。桌面冒烟模式不启动更新。
- 首次无缓存时后台检查，之后间隔 24 小时。固定读取 https://providerlist.dev/v1/manifest.json ，版本变化才下载同目录 models.json 和 offerings.json。禁止重定向，单文件最多 8 MiB，超时 12 秒。校验版本、字节数、SHA-256 和聊天字段后用临时文件原子替换，再切换内存索引。失败保留上次有效结果。菜单和聊天不等待网络。
- 按 provider_id、service_id、供应项 id 精确匹配。公开 v1 的 offerings 目前未普遍提供 model_ref，因此优先使用明确返回的引用，其次使用随包精确映射。已知引用从 models 按完整 ID 更新。未知引用只提供供应项，不按相似名字推测能力。远端明确非 active 的聊天项从目录删除，未出现的随包项保留。新增映射需要更新随包快照或上游提供引用。

## 模块与边界

| 模块 | 使用的数据 |
| --- | --- |
| catalog.ts | Qwen 对应 alibaba，GLM 和 GLM Coding 对应 zhipu，MiMo 对应 xiaomi，其余支持的云厂商使用同名标识。OpenAI、Anthropic 默认 global，其他默认 cn。MiniMax、智谱、百炼按已知国际端点切换。自定义 OpenAI、Anthropic 代理和本地模型不按名字推断官方目录。 |
| registry.ts 的 providerCapabilityPreview | 提供 provider_models、model_ref、context_limit、output_limit。上限供预览，不改用户配置。Web 的 createProviderCapabilityPreview 和桌面 capabilities 共用此函数。 |
| registry.ts 的 providerSelection | 输入模态、工具、思考和结构化输出受模型记录及协议限制，显式能力覆盖优先。结构化输出不会仅凭一个布尔值开启协议未实现的格式。 |
| chatReasoningOptions 与 withChatReasoning | 只提供协议能发送的档位，提交时再次校验。布尔思考开关不生成虚构档位。MiniMax 对有明确档位的转售模型读取规范模型档位，M3 保留原协议开关。 |
| diagnostics.ts 的 listProviderModels | 只访问配置对应的接口。MiniMax Anthropic 同样发出实际请求。接口不支持时由界面提示并保留可用目录。 |
| ModelPicker 与 useModelDirectory | 选择、过滤、请求隔离和官方优先级。不会将用户密钥、输入或模型配置发送给 ProviderList。 |

测试覆盖见 Core 的 providerlist.test.ts、桌面的 agent-model.test.ts 和共享界面的 ProfileByokPane.test.ts。
