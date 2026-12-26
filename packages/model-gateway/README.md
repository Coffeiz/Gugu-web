# @gugu/model-gateway · 模型网关架构

用户在桌面端选择模型并发送消息后，宿主先判断谁可以使用哪个模型、使用哪份凭据。WebHost 通过这个 Node.js 共享包统一网络配置、锁定上游模型名，并按需将厂商响应转换成可取消的字节流。

包入口为 [src/index.ts](src/index.ts)。它提供协议、网络、模型选择和用量解析，Core 依赖网关，由宿主进程直接调用，无需单独部署。即时通讯的连接、收发和事件处理见 [IM 网关](../gateway/README.md)。

## 接入哪个入口？

| 需要的能力 | 公开入口 |
| --- | --- |
| 对话、流式响应、厂商协议 | `@gugu/model-gateway/providers` |
| Node 网络与代理 | `@gugu/model-gateway/node` |
| 媒体探测、生图 | `@gugu/model-gateway/media-probe`、`@gugu/model-gateway/image-generation` |
| 目录合并、默认项与恢复 | `@gugu/model-gateway/catalog`、`@gugu/model-gateway/selection` |
| Agent 会话上下文与续跑 | `@gugu/core/providers` |

宿主直接导入网关。Core 的 Provider 入口只导出会话运行时及其接线契约。浏览器使用纯规则入口，不加载 Node 传输。

## 桌面端发送消息后，由谁调用模型？

**模型配置的位置决定请求从哪里发出。** 本机配置由桌面端直接调用。选择 WebHost 的管理员预设或个人配置时，桌面端把请求交给 WebHost，由它校验权限并调用模型。

```mermaid
flowchart TD
    Message["用户选择模型并发送消息"] --> Source{"模型配置在哪里？"}

    Source -->|本机| Local["桌面端读取本机配置"]
    Local --> LocalProvider["桌面端通过网关 调用模型"]

    Source -->|WebHost| Host["WebHost 校验账号与模型权限"]
    Host --> Gateway["模型网关锁定模型名并适配请求"]
    Gateway --> HostProvider["WebHost 通过网关 调用模型"]

    LocalProvider --> Model["厂商 API 或本地模型服务"]
    HostProvider --> Model
```

## 各层职责

管理员测试模型、查询目录和转写语音也会使用共享网络策略，无需经过图中的对话请求体处理。

| 层 | 负责的决策 | 代码入口 |
| --- | --- | --- |
| Desktop | 解析会话绑定、账号偏好与本机选择，决定走哪个宿主 | [model.ts](../../apps/desktop/src/main/modules/agent/model.ts) |
| WebHost | 校验账号归属，解析管理员预设或个人凭据，提供模型单次输出上限 | [desktop-inference.ts](../../apps/web-host/src/modules/byok/desktop-inference.ts) |
| Model Gateway | 生成传输选项、约束模型请求体、适配响应流 | [请求校验与转发](src/relay.ts)、[账号目录](src/catalog.ts)、[绑定选择](src/selection.ts)、[用量解析](src/usage.ts) |
| 网关驱动 | 实现厂商协议、地址校验、DNS 解析、代理隧道和 HTTP 连接 | [协议注册表](src/providers/registry.ts)、[Node 传输](src/providers/transport/node.ts) |

共享包可以要求上游返回用量。WebHost 保存[用量统计](../../apps/web-host/src/modules/byok/desktop-platform-usage.ts)，不按账号累计用量拒绝请求或缩减输出。客户端断开时取消上游请求。WebHost 通过[迁移 0084](../database/src/migrations/0084_relay_usage.ts)增加调用 ID 和终态报告。同一账号的同一次转发只入库一次。

## 公开接口

从 `@gugu/model-gateway` 根入口导入。宿主可以只使用需要的部分。

| 接口 | 输入与结果 |
| --- | --- |
| `modelNetwork(env, connectTimeoutMs?)` | 快照代理和证书配置，返回 Node 传输选项。默认连接超时 10,000 毫秒，默认禁止本地访问。 |
| `providerNetwork(env, provider?, connectTimeoutMs?)` | 在上述策略上，按去空格、转小写后的服务商名称识别 `local` 和 `ollama`。 |
| `modelTransport(options, allowLocal?)` | 创建 网关传输实例。第二个参数可由可信宿主显式覆盖本地访问许可。 |
| `modelPayload(body, model, protocol?)` | 返回新的请求体，使用宿主选定的模型名覆盖客户端值。协议参数决定是否追加下表中的约束。 |
| `gatewayRequest(transport)` | 将已有传输适配为返回 `Response` 的请求函数，供目录 GET 和 JSON POST 使用。 |

### 对话请求体

| 协议条件 | 共享处理 |
| --- | --- |
| 所有请求 | 最终的 `model` 取自宿主解析后的上游配置。 |
| `responses` | 强制 `store: false`。 |
| `openai` 且 `stream === true` | 合并已有的对象型 `stream_options`，强制 `include_usage: true`。 |
| 未传协议 | 仅覆盖模型名。WebHost 个人配置和管理员预设都显式传入协议。 |

例如，客户端提交的是展示用的模型别名，宿主已将其解析为实际模型。以下示例展示请求体变化，无需网络访问。

```ts
import { modelPayload } from '@gugu/model-gateway'

const body = modelPayload(
  { model: 'alias', stream: true, stream_options: { include_usage: false } },
  'selected-model',
  'openai',
)
// 结果为 { model: 'selected-model', stream: true, stream_options: { include_usage: true } }
```

宿主必须在调用前完成授权、字段校验和模型单次输出上限校验。模型选择跟随宿主传入的结果，共享包不会自动挑选厂商、切换备用模型或重试请求。

## 网络策略与代理

[WebHost 装配](../../apps/web-host/src/startup/app.ts) 决定使用哪条出口。排查连通性时，先确认实际调用是否使用环境代理。

| 请求路径 | DNS 与访问规则 |
| --- | --- |
| 直连或命中 `NO_PROXY` | 本地解析并固定目标地址。普通公网请求拒绝私网和合成地址。 |
| 开发环境且请求实际经过代理 | 当 `NODE_ENV=development` 时，网关允许代理解析目标域名。本地解析出的合成地址可交给代理处理，明确的私网目标仍受限制。 |
| 生产环境或未指定开发模式 | 使用权威解析，即使走代理也需要通过本地目标地址校验。 |
| WebHost 管理员安全出口 | [安全出口](../../apps/web-host/src/adapters/network/safe-egress-proxy.ts)保留独立的代理和 DNS 校验。配置代理时通过代理执行 DoH，解析失败即拒绝。 |
| 显式本地模型 | 传输实例和单次请求都必须允许本地访问。宿主负责校验配置来源与账号权限。 |

环境代理支持 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY` 和 `NO_PROXY`，同名小写变量优先。自定义证书来自 `SSL_CERT_FILE` 和 `SSL_CERT_DIR`。修改环境后需重新创建网络快照和传输实例。连接超时只约束建连阶段，首字、流式空闲和任务总时限由调用方另行控制。

### 流式响应与异常

`gatewayRequest` 接受字符串或 URL 对象，方法限定为 GET 和 POST。传入请求体时需要先序列化为字符串。它向下传递 `AbortSignal`，按消费者读取速度拉取字节。桌面转发用 `observeRelayBody` 按需读取 SSE、NDJSON 或 JSON，每次消费结束只报告一次。宿主负责保存用量。`details` 中缺报的计量项为 null，推理令牌不再叠加到输出令牌中。

- 收到 3xx 时取消上游并抛出协议错误，不跟随重定向。4xx 和 5xx 保留为 HTTP 响应，宿主负责脱敏和错误映射。
- 204、205 返回空响应。网关已处理解压，适配器移除原始编码与长度头。
- 消费方提前结束时应取消响应流，释放上游连接。创建传输实例的一方负责在生命周期结束时调用 `close()`。
- 没有 HTTP 状态码时，先检查 DNS、代理、证书和超时。收到 401 时再核对凭据与接口。流式中断后不能据此断定厂商没有执行请求。

## 构建与验证

在仓库根目录执行，首次构建包含上游依赖。

```sh
corepack pnpm --filter @gugu/model-gateway... build
corepack pnpm --filter @gugu/model-gateway typecheck
corepack pnpm --filter @gugu/model-gateway test
```

[网络回归测试](tests/network.test.ts)使用临时代理、合成 DNS 结果和模拟响应，覆盖开发代理与直连的边界、私网拒绝、流式取消、重定向及协议参数。宿主的账号隔离、并发调用与断流取消另见 [WebHost 个人配置测试](../../apps/web-host/tests/byok/desktop-inference.test.ts)和[平台模型测试](../../apps/web-host/tests/byok/desktop-platform.test.ts)。

实施记录见[模型网关独立化与宿主边界 PRD](../../docs/prds/completed/%5B已完成%5DPRD-LLM-34-模型网关独立化与宿主边界.md)。
