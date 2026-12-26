# @gugu/scheduler

Gugu 的独立 TypeScript 调度包。SaaS、Web Host 和桌面端可以复用相同的排程规则。包无运行时依赖，通过端口接入任务仓储、租约、触发收据和业务执行。通用 SQL 适配由 `@gugu/database/scheduled-tasks` 提供。Core 负责绑定可信身份、Agent、工作区权限和 RAG，渠道投递由宿主装配。

## 目录职责

```text
packages/scheduler/
├── src/
│   ├── index.ts               公开 API
│   ├── cron.ts                Cron 校验、匹配和触发时间
│   ├── interval.ts            间隔触发窗口
│   ├── next-fire.ts           周期任务的下一次触发
│   ├── normalize-schedule.ts  任务输入校验及日期序列化
│   ├── date-time.ts           日历日期键和时区零点
│   ├── timer.ts               定时器、任务协调及生命周期
│   ├── runner.ts              一次性任务租约、执行和恢复
│   ├── repeating-dispatch.ts  周期触发去重与执行
│   └── tasks/
│       ├── index.ts           任务用例 API
│       ├── task-write.ts      创建、更新与输入校验
│       ├── task-delete.ts     归属内删除与提交后事件
│       ├── run-now.ts         手动运行、失败重试与等待窗口
│       └── test-notify.ts     试投递编排
├── package.json               导出、构建入口与依赖
├── tsconfig.json              TypeScript 编译配置
└── dist/                      构建生成的 JavaScript 和类型声明
```

## 公开 API

从 `@gugu/scheduler` 导入以下能力。

| API | 契约 |
|---|---|
| `normalizeSchedule(input, validateCron, now?)` | 校验并规范化一次性、Cron、间隔任务。失败抛出 `ScheduleValidationError`。`scheduleTimestamp`、`scheduleMicroseconds`、`shanghaiWallMilliseconds` 支持现有时间编码。 |
| `validateTaskCron`、`matchesCronMinute`、`nextCronFire` | 按兼容 APScheduler 的现有规则校验、匹配和计算触发。Cron 使用上海时区。可用 `crontabWeekdayToApscheduler` 转换传统 crontab 的星期字段。 |
| `nextIntervalFire(input)` | 以开始时间为锚点，返回大于等于 `after` 的下一次触发。 |
| `nextRepeatingFire(schedule, after)` | 返回严格晚于 `after` 且在计划窗口内的下一次触发。无匹配时返回 `null`。 |
| `createScheduledTaskTimer(options)` | 注入任务读取、触发回调、时钟、定时器和诊断处理。返回 `start()`、`refresh()`、`stop()`。默认每 30 秒对账，`stop()` 等待协调和在途触发结束。 |
| `ScheduledTaskRunner` | 使用 `OnceTaskRepository`、`ScheduledTaskLease` 和执行回调运行一次性任务。提供 `runDue`、`recoverAbandoned`、`collectExpiredOnce`。 |
| `dispatchRepeatingFire(options)` | 获取任务租约后复核计划，通过 `ScheduledFireReceipts` 原子认领触发。返回 `busy`、`stale`、`duplicate`、`completed` 或 `unknown`。 |

`@gugu/scheduler/date-time` 导出 `dateKeyInTimeZone` 和 `startOfDateKeyInTimeZone`。调度 API 的数字时间为 Unix 毫秒。

租约端口必须用持有者令牌做条件续租和释放。触发收据必须原子保证同一任务、同一触发时刻只有一次认领。执行器应在模型调用和投递等副作用边界调用 `assertLease()`。已认领或结果未知的周期触发不会被自动重发。外部投递成功后、回执提交前的进程中断仍可能留下未知结果，投递端需要自己的幂等契约。

## 任务用例与数据库适配

| API | 契约 |
|---|---|
| `@gugu/scheduler/tasks` 的 `createScheduledTask`、`updateScheduledTask` | 校验计划、渠道和工具字段，通过调用方端口解析资源并持久化。 |
| `createScheduledTaskDeleter` | 通过可信归属端口解析 owner，删除事务提交后发布事件。 |
| `createScheduledTaskRunNow` | 先读取 owner 下的任务，再进入试运行或失败一次性任务的重试。等待窗口到期时返回运行中，后台操作继续。 |
| `createScheduledTaskTestNotifier` | 解析并执行测试投递，通过端口接入实际渠道。 |
| `@gugu/database/scheduled-tasks` | 一次性和周期任务仓储、触发收据、SQLite 租约、列表及删除 SQL。调用方注入时间和身份编码，以及事务内的删除、停用钩子。 |

Core 的 `packages/core/src/tasks/` 装配任务读写、执行计划、仓储和授权。桌面本地 SQLite 与 IM 的适配也放在这里，Core runtime 负责接收命令和跟踪运行。定时任务 Agent 的工具和上下文装配位于 `agent/scenes/task/`。

桌面宿主在 `apps/desktop/src/main/modules/scheduled-tasks/` 实现轮询、IPC 和系统通知。Web Host 在 `apps/web-host/src/modules/scheduled-tasks/` 装配 HTTP、后台计时器、租约及投递。两端通过 Core 使用同一份到期清理仓储，桌面按当前用户和在途任务保护集合收敛删除范围，Web Host 按任务租约避免与投递并发删除。

`fire-window.ts` 维护触发和过期窗口。手动执行按当前时间判断，计划执行允许恰好等于结束时间的触发。Web Host 计时器允许迟到 1 秒，桌面轮询允许在 2 分钟内补领。

## Gugu 独立 Worker

Gugu 的宿主适配器通过 TypeScript API 启动 Worker。调用方可以在自己的服务进程中装配和关闭它。下例使用统一命名后的宿主包名，导入时以 [Web Host 的 name 和 exports](../../apps/web-host/package.json) 为准。

```ts
import { startScheduledTaskWorker } from '@gugu/web-host/scheduler-worker'

const worker = await startScheduledTaskWorker(environment)
// 在服务关闭钩子中等待在途执行结束。
await worker.close()
```

`environment` 使用 Web Host 的现有运行配置契约。Worker 不绑定 HTTP 端口。其他 SaaS 运行时也可以直接导入 `@gugu/scheduler`，注入其自身的任务仓储、租约和执行端口。

同一个部署中的 API 进程使用 `GUGU_WEBUI_SCHEDULER_MODE=external`，关闭 API 进程内的到期调度。未设置该值时由 API 内嵌调度。两种模式默认都启用一次性和周期任务，可用 `GUGU_WEBUI_ONCE_TASK_WORKER_ENABLED` 和 `GUGU_WEBUI_REPEATING_TASK_WORKER_ENABLED` 关闭单类任务。采用独立模式时，两类进程的任务开关应保持一致。

### 调度与执行边界

- API 和 Worker 连接同一个 PostgreSQL 数据库及 schema。任务写入提交后，内嵌模式直接重新排程，外部模式通过 `pg_notify` 发送 schema 名。每个独立 Worker 额外使用一个支持会话级 `LISTEN` 的专用连接，重连后重新读取任务。通知不持久化，定期协调仍按原误点窗口处理。
- 手动运行、一次性和周期执行共用 `scheduled_task_leases`。按任务 ID 原子领取，使用数据库时钟判断过期。续租必须持有当前有效令牌，释放只匹配自己的令牌。失租后阻止后续投递，已发出的外部请求无法撤回。周期触发收据继续防止同一触发重复执行。
- 管理员关闭某类调度后，Agent 仍能发现创建和更新工具，尝试启用对应任务会收到明确拒绝，可保存停用任务。独立进程同时关闭两类任务会拒绝启动。
- 调度、手动提醒和站内通知落库不依赖 Redis。Web Agent 运行、模型任务、实时通知和 IM 仍需对应的运行环境。未配置实时发布时，站内通知可保存但无法实时推送。桌面继续使用 SQLite 租约。

### 升级到 0082

1. 备份数据库，停止旧版调度和手动执行入口，等待在途任务结束。Redis 锁和 PostgreSQL 租约互不可见，不能混跑新旧执行者。
2. 应用 `0082_scheduled_task_leases`，新增租约表，保留任务 ID、计划和触发收据，无需迁移临时锁。
3. 启动新版 API。外部模式同时启动独立 Worker，并确保两边的调度开关一致。用一次性站内提醒验证实际投递。

## 开发验证

```sh
corepack pnpm --filter @gugu/scheduler build
corepack pnpm --filter @gugu/core build
corepack pnpm --filter ./apps/web-host exec node --import tsx --test "tests/scheduled-tasks/schedule/*.test.ts" "tests/scheduled-tasks/run/*.test.ts"
```

Web Host 的调度用例验证通过真实调用入口消费包 API。调度集成用例需要隔离的 PostgreSQL。

将测试数据库连接通过 `GUGU_WEBUI_TEST_DATABASE_URL` 注入，然后运行 `corepack pnpm --filter ./apps/web-host exec node --import tsx --test tests/host/main/scheduler-worker.integration.test.ts`。用例分别使用默认内嵌模式和两个独立 Worker，验证 API 改期唤醒、重复竞争去重和退出清理。
