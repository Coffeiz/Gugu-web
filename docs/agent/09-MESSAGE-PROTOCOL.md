# 消息、交互和历史

[目录](00-INDEX.md) · [English](en/09-MESSAGE-PROTOCOL.md)

## 重连时如何补读

```mermaid
sequenceDiagram
    participant UI as 客户端
    participant Stream as 事件流
    participant Store as 持久存储
    UI->>Stream: 订阅 Run 并传入 afterSequence
    Stream->>Store: 按身份读取游标之后的事件
    Store-->>Stream: 已提交事件
    loop 逐项核验
        Stream-->>UI: 身份一致且序号连续的事件
    end
    Stream->>Store: 读取最新状态与序号
    alt 存储序号领先
        Stream->>Store: 继续补读
    else 进入等待或终态
        Stream-->>UI: 结束本次订阅
    else 运行中
        Stream->>Stream: 等待通知或轮询
    end
```

[事件流](../../packages/core/src/agent/run/event-stream.ts)要求下一条事件属于同一运行且序号恰好加一。假设已经应用到 41，收到 43 时不能跳过 42。读到 `final` 直接结束，图中后续状态检查只用于尚未读到最终事件的情况。启动失败和重建受阻另有状态投影。

切换会话时将游标与对应 Run 一起保存。历史回放用于还原当前界面，工具开始事件不能再次触发执行。遇到 `waiting` 时保留待处理项，提交有效交互后再接续观察。

## 三类记录

| 记录 | 用途与边界 |
| --- | --- |
| 客户端消息与回执 | 主人、会话范围和客户端消息 ID 确定重放范围。消息携带正文、附件或引用，不能只按文本是否为空判断有效性。 |
| 运行事件 | 进度、模型输出、工具调用、交互和终态按 Run 与序号关联。宿主将已提交事件投影给 UI 或平台。 |
| 模型历史 | [历史模块](../../packages/core/src/agent/context/history/)按角色、顺序和工具调用关系整理后续输入。展示时折叠的工具行和进度提示不应直接拼入模型历史。 |

## 传输与重连

[聊天帧编码](../../packages/core/src/agent/chat-sse.ts)以 `data: ` 开头，后接一个 JSON 对象和空行。解码器跨网络块保留未完成的 UTF-8 字符和数据行。不能假设一次读取就是一个完整事件。恢复时按持久事件、游标与当前运行状态核对，IM 另有平台投递回执。

## 交互

[交互模块](../../packages/core/src/agent/interactions/)区分问题回答、动作确认、授权与凭据输入。回复必须匹配当前主体和待处理交互。直接文本只有在允许文本消费时才可作为回答。成功消费后，旧问题卡片根据持久投影结束等待；重复提交不能再次恢复 Run。敏感输入走专用处理，不能写入普通日志或 trace。

## 附件和引用

聊天附件由宿主按账号存入 `.chat_attachments/` 并通过授权记录定位。发送或生成附件并不等于保存到个人文件。读取引用先检查所属会话、对象范围及实际可访问性。预览快照不能替代打开原对象的授权。清理附件时核对持久引用，避免误删仍被历史消息使用的文件。

回归应覆盖断行和多字节分片、重放、空正文带引用、跨账号附件、取消与重连、重复回答和工具结果顺序。

## 区分发言人和模型角色

跨会话消息在目标会话中使用 `role=user` 触发处理，`origin=agent` 标记实际来源。`content_json` 的 `agent-message` 块携带 `from_session_id`、`from_session_title`、`from_source`、`from_message_id` 和 `sent_at`，正文在独立文本块。界面据此展示咕咕消息和回到来源会话的入口。历史回放时保留来源，不能仅凭角色显示为用户亲自发送。

## 源码入口

对照帧格式、持久事件序号和展示投影。

[`chat-sse.ts`](../../packages/core/src/agent/chat-sse.ts) → [`run/event-stream.ts`](../../packages/core/src/agent/run/event-stream.ts) → [`run/event-projection.ts`](../../packages/core/src/agent/run/event-projection.ts)
