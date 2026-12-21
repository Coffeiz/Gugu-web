# 网页读取与下载工具

组入口见 [index.ts](./index.ts)。[工具开发规范](../README.md) 定义共同的参数校验、能力装配、授权和错误处理。

## 返回与权限

宿主在打开公网流之前校验网络目标、容量及文件落点。响应区分正文结果、单项失败与取消；下载写入使用当前可信文件范围。

桌面主会话和已验证的桌面 IM 主人（私聊、群聊）可通过 `http_get`、`web_download` 和 `view_media` 直连 localhost、回环地址或 RFC 1918 私有 IPv4 地址。localhost 固定为 IPv4 回环。内网请求应省略 `use_proxy` 或指定 false。普通群成员、定时任务和 WebHost 使用公网校验。每次调用依据可信运行身份授权，域名解析到内网地址时仍拒绝访问。

## 工具契约

### `http_get`

读取授权范围内的 URL 正文；单次最多并行读取 5 个 URL，不跟随重定向。

实现与返回契约见 [createHttpGetTool](./tools.ts#L181)。执行类型为 `read`。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `url` | 否 | `type='string'` |
| `urls` | 否 | `type='array'`，`minItems=1`，`maxItems=5`，`items={ type: 'string', minLength: 1 }` |
| `use_proxy` | 否 | 布尔值。策略与 `web_download` 相同。 |
| `max_chars` | 否 | `type='integer'` |
| `headers` | 否 | `type='object'` |

### `web_download`



实现与返回契约见 [createWebDownloadTool](./tools.ts#L309)。执行类型为 `write`。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `url` | 是 | `type='string'`，`minLength=1` |
| `file_name` | 否 | `type=['string', 'null']` |
| `use_proxy` | 否 | 布尔值。省略时沿用宿主设置，`true` 要求使用已配置的代理，`false` 请求直连。 |

桌面端使用系统代理。Web Host 使用管理员的出站代理，启用后禁止通过 `false` 绕过。
