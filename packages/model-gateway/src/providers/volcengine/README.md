# 火山方舟 Provider

本目录实现火山方舟北京地域 Seedream 5.5、5.0-pro、5.0-flash 和 4.0 的文生图和参考图编辑。桌面端和 Web Host 主会话共用该适配器。真实方舟请求仍待双端实机验收。

- 工具使用共享的 `generate_image`。当前 Run 只公开所绑定模型支持的参数。绑定、确认、参考图读取授权、提交状态和会话附件沿用现有链路。
- 两种操作共用 `POST /api/v3/images/generations`。仅接受已授权的参考图字节，单图编码为 Base64 Data URI 字符串，多图按顺序编码为数组。单图最多 30 MB，咕咕限制编码后的请求体不超过 64 MiB。
- API Key 通过现有凭据配置保存。配置界面可以填写带版本的模型 ID，也可通过「获取列表」按官方模型名称选用。已保存的 `ep-…` 接入点采用 Seedream 5.5 能力，需在方舟控制台绑定到该模型。测试按钮只读模型目录，用于检查凭据，实际生图权限与额度由生成请求确认。
- 「获取列表」调用方舟 `GET /api/v3/models`，只展示账号实际返回的生图模型。5.0-lite 与 4.5 已于 2026-11-24 关停，若列表仍返回则标记已下线。 [方舟下线公告](https://console.volcengine.com/ark/region:cn-beijing/docs/model-deprecation-notice)
- 当前每次请求生成一张图片，结果由宿主通过安全出口下载并交付到当前会话。顶层和图片项中的方舟错误码映射为脱敏错误。网络中断及服务端错误导致提交状态无法确认时禁止自动重发。提示词、图片数据、凭据和临时下载链接不进入常规日志。

[火山方舟生图接入 PRD](../../../../../docs/prds/completed/%5B已完成%5DPRD-MEDIA-2-Agent生图工具接入火山方舟.md) · [共享媒体生成工具](../../../../core/src/agent/tools/media-generation/README.md) · [火山方舟官方生图 API](https://console.volcengine.com/ark/region:cn-beijing/docs/image-generation-api) · [方舟错误码](https://console.volcengine.com/ark/region:cn-beijing/docs/error-codes)
