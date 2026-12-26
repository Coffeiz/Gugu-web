# 日历工具

组入口见 [index.ts](./index.ts)。[工具开发规范](../README.md) 定义共同的参数校验、能力装配、授权和错误处理。

## 返回与权限

读取返回活动及 `reminders`；日期解释依赖可信时区。创建、修改和删除由宿主分别装配。删除确认锁定 owner、目标及版本，变更与 Undo 通过共享日历服务提交。

## 工具契约

### `list_events`

查询本地活动和已启用的 ICS 订阅镜像，按日期、类型和订阅来源筛选。`from` 和 `to` 包含当天。跨日订阅活动与范围重叠时返回一次。订阅项的 `date`、`time` 和 `end_time` 使用咕咕日历时区，`start` 和 `end` 保留镜像时间，全天活动的 `end` 为排他日期。本地活动的 `reminders` 可提交给 `update_event`。订阅项带 `source`，只读且无本地活动 ID。

实现与返回契约见 [createListEventsTool](./index.ts#L28)。执行类型为 `read`。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `from` | 否 | `type='string'` |
| `to` | 否 | `type='string'` |
| `type` | 否 | `type='string'`，`enum=['event', 'deadline']` |
| `subscription` | 否 | 订阅名称或订阅 ID，精确匹配。提供时只返回 ICS 订阅活动 |

成功结果的内部 `ToolResult` 包裹示例。`value` 是活动数组，同时包含本地活动与匹配的订阅活动。模型侧将它格式化为 `[tool_result]list_events · success`，在 `[items]` 下按序列出活动及提醒。

```json
{
  "kind": "completed",
  "successful": true,
  "mutated": false,
  "value": [
    {
      "id": null,
      "title": "发布排期",
      "type": "event",
      "date": "2026-12-04",
      "time": "09:00",
      "end_time": "10:00",
      "project_id": null,
      "description": null,
      "reminders": [],
      "start": "2026-12-04T01:00:00Z",
      "end": "2026-12-04T02:00:00Z",
      "timezone": "Asia/Shanghai",
      "all_day": false,
      "read_only": true,
      "source": { "provider": "ics", "subscription_id": "e9674451-9e9b-4eaa-a840-8e8ad4770500", "label": "活动排期" }
    }
  ]
}
```

### `create_event`

创建日历活动或截止提醒；全天活动传 all_day=true，定时活动需提供 time；reminders 可设置提前时间和通知渠道；到点直接发送活动标题和时间，不调用模型。

实现与返回契约见 [createCalendarEventCreateTool](./index.ts#L188)。执行类型为 `write`。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `title` | 是 | `type='string'` |
| `date` | 是 | `type='string'` |
| `time` | 否 | `type='string'` |
| `end_time` | 否 | `type='string'` |
| `type` | 否 | `type='string'`，`enum=['event', 'deadline']` |
| `project_id` | 否 | `type='integer'` |
| `description` | 否 | `type='string'` |
| `all_day` | 是 | `type='boolean'` |
| `reminders` | 否 | `type='array'`，`maxItems=20`，`items={ type: 'object', properties: { lead_minutes: { type: 'integer', minimum: 0 }, channels: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: ['web', 'feishu', 'qq', 'wechat', 'telegram'] } }, delivery_mode: { type: 'string', enum: ['owner_private', 'current_group'] }, enabled: { type: 'boolean' }, }, required: ['lead_minutes'], additionalProperties: false }` |

### `update_event`

修改日历事件及其提醒；按 event_id 或标题 event（可附 on_date）定位。reminders 省略表示不改，提供数组表示整体替换，空数组清除提醒。活动提醒到点直接发送活动标题和时间，不调用模型。

实现与返回契约见 [createCalendarEventUpdateTool](./index.ts#L344)。执行类型为 `write`。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `event_id` | 否 | `type='integer'` |
| `event` | 否 | `type='string'` |
| `on_date` | 否 | `type='string'` |
| `title` | 否 | `type='string'` |
| `date` | 否 | `type='string'` |
| `time` | 否 | `type='string'` |
| `end_time` | 否 | `type='string'` |
| `type` | 否 | `type='string'`，`enum=['event', 'deadline']` |
| `project_id` | 否 | `type='integer'` |
| `description` | 否 | `type='string'` |
| `all_day` | 否 | `type='boolean'` |
| `reminders` | 否 | `type='array'`，`maxItems=20`，`items={ type: 'object', properties: { lead_minutes: { type: 'integer', minimum: 0 }, channels: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string', enum: ['web', 'feishu', 'qq', 'wechat', 'telegram'] } }, delivery_mode: { type: 'string', enum: ['owner_private', 'current_group'] }, enabled: { type: 'boolean' }, }, required: ['lead_minutes'], additionalProperties: false }` |

### `delete_event`

软删除一个或多个日历事件及其提醒；普通模式逐次确认，自动模式在事务授权通过后直接执行，可在当前运行中撤销。单项支持 event_id 或事件标题 event，批量传 event_ids。

实现与返回契约见 [createCalendarDeleteTool](./index.ts#L556)。执行类型为 `write`。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `event_id` | 否 | `type='integer'` |
| `event_ids` | 否 | `type='array'`，`maxItems=50`，`items={ type: 'integer' }` |
| `event` | 否 | `type='string'` |
| `on_date` | 否 | `type='string'` |

桌面和 Web Host 的日历创建、修改、删除使用同一运行的撤销上下文 `agent:<sessionId>:<runId>`（最多 128 字符）。`undo_last_action` 按此上下文查找，不能只写入会话 ID。
