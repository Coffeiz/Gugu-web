# PRD-CALENDAR-1：外部日历同步

> 状态：🟡 Google 与 ICS 只读同步已有共享实现，macOS 已有 EventKit 桥。真实来源、重启恢复与原生日程写回仍待验收或实施。
> 创建：2026-12-01
> 最近更新：2026-12-26
> 范围：Google Calendar（Web、Windows、macOS）、Apple EventKit（macOS 桌面）。滴答清单国区纳入后续接入评估。

读入路径见 [Google 和 ICS](../../packages/core/src/calendar/sync/providers/) 及 [桌面系统日历桥](../../apps/desktop/src/main/calendar-sync/eventkit/)。读入外部镜像与把本地修改写回提供商分开验收。

## 1. 背景与目标

用户可以在咕咕的现有日历里查看工作和个人日程，并把选中的咕咕日程同步到外部账户。同步按账户和日历启用，外部日程保留来源标识。首版支持外部日程只读叠加，以及咕咕原生日程单向写回。对同一事件的双向编辑、邀请及 RSVP、重复事件写回和跨平台 iCloud 接入留到后续。

| 提供商 | 支持端 | 接入 |
| --- | --- | --- |
| Google Calendar | Web、Windows、macOS | Calendar API。Web 使用授权码回调，桌面通过系统浏览器与回环回调完成 OAuth，使用 PKCE |
| Apple 日历 | macOS 桌面 | EventKit 读取系统已配置的日历，支持 iCloud 和本机日历。根据系统版本使用对应权限 API |
| iCloud CalDAV | 后续评估 | 验证可用授权方式、日历发现、同步和写回以后再确定范围 |
| 滴答清单（国区） | 后续评估，目标覆盖 Web、Windows、macOS | 优先支持清单日历 URL 只读订阅；官方 MCP 用于按需查询滴答已关联的第三方日程 |

## 2. 用户流程与需求

1. **连接账户**。从日历侧栏打开「管理日历」。连接后列出可访问的日历。用户勾选后开始首次同步，可随时切换日历可见性、立即同步、重新授权或断开。桌面连接保存在当前设备，Web 连接归当前账户。界面应标明连接范围。
2. **查看外部日程**。月视图和周视图显示所选外部日历，以来源和颜色区分。点击可查看详情。外部日程只读，隐藏日历仅改变显示。同步拉取新增、修改和删除，并保留全天日期、时区、重复实例和例外。首版仅展示日历原有提醒信息，咕咕不会为导入日程额外投递通知。
3. **写回咕咕日程**。用户显式启用写回权限后，为每个连接选择或创建专用「咕咕」日历。用户在原生日程上选定同步目标，首版支持单次及全天事件。编辑和删除通过已有映射更新外部副本，包括日历界面与 Agent 的变更。外部编辑不会反写咕咕。若检测到外部副本被修改或删除，标记冲突，提供「恢复为咕咕版本」和「停止同步」两个操作。
4. **查看状态**。显示同步中、上次成功时间、待发送、需要授权和失败。失败时保留上次同步成功的数据。Web 后台运行同步，桌面应用运行期间执行同步，重开后补拉。授权失效时暂停相关连接，用户重新授权后继续。
5. **断开连接**。停止后台任务，清除凭据及本地外部镜像。默认保留已写到外部的副本。用户可以在断开前明确选择删除本连接创建的副本，失败时报告剩余项。原生日程始终保留。

## 3. 同步和数据规则

- 共享层保存连接、已选日历、外部事件镜像、同步游标、写回映射和待发送记录。所有读取与写入使用可信 owner 上下文。凭据由宿主保存在加密存储中，日志和同步响应仅暴露必要的状态。
- 外部镜像用「连接、日历 ID、提供商事件实例 ID」识别。全天事件保留日期和排他的结束日期，有时间事件保留时间点和原始时区。Google 重复实例及例外、EventKit 指定日期范围内的事件均按提供商语义映射，取消实例从镜像移除。
- Google 首次分页读取，全部页面提交后更新游标。后续使用同一查询口径按 `syncToken` 增量读取。遇到 `410` 时重建对应日历的外部镜像，保留原生日程和写回映射。EventKit 在有界时间窗口内比较快照，系统日历变更触发重新读取，同步完成后再发布日历刷新事件。
- 原生日程变更和写回任务一起持久化。按日程和连接保存版本及映射，重复消费、进程重启和网络重试应收敛到同一个副本。创建请求结果未知时先查找已创建的副本，再决定是否重试。发现外部版本变化时暂停自动覆盖。
- Web 和桌面每 1 小时后台同步一次。桌面打开日历或回到前台时检查镜像是否超过 15 分钟，同时提供手动同步。后续 Web 可使用 Google `events.watch` 接收变更通知，合并通知后按游标拉取，并用低频轮询补偿漏推。
- 桌面优先使用 `GUGU_DESKTOP_GOOGLE_CALENDAR_CLIENT_ID` 和 `GUGU_DESKTOP_GOOGLE_CALENDAR_CLIENT_SECRET`。两项均未设置时，复用 Gmail 的 `GUGU_GMAIL_OAUTH_CLIENT_ID` 和 `GUGU_GMAIL_OAUTH_CLIENT_SECRET`。复用的 Google Cloud 项目需启用 Calendar API，日历权限单独授权。系统浏览器回调到临时本机端口，凭据使用系统安全存储加密后保存在本地 Core 数据库。没有可用配置时隐藏工具栏的「管理日历」。
- 咕咕生成的外部副本在对应原生日程可见时合并显示，避免同一日程出现两次。首版不会自动合并来自 Google 和 EventKit 的独立日历，用户可以取消勾选重复来源。

## 4. 多种外部日历订阅

在「管理日历」中按接入方式选择来源。各种来源共用日历选择、只读展示、刷新状态和断开流程，具体同步方式由对应来源决定。

| 接入方式 | 示例 | 计划 |
| --- | --- | --- |
| iCalendar（ICS）订阅 URL | 滴答清单、Google Calendar、Apple 日历提供的订阅链接 | 首批实现通用订阅入口。接受 HTTPS 链接，将 `webcal://` 转成 HTTPS 后按同样规则校验和拉取 |
| CalDAV 账户 | 支持 CalDAV 的日历服务 | 后续验证授权方式、发现多个日历和增量同步，再确定首批服务商 |
| 服务商账号连接 | Google Calendar | 沿用现有 OAuth 接入，连接后可选择多个日历 |
| 系统日历连接 | macOS EventKit | 沿用系统授权，读取已添加到 macOS 的日历 |

- **订阅外部日历**。用户在「管理日历」粘贴 iCalendar（ICS）订阅地址，验证成功后为其命名并选择是否显示。Web、Windows 和 macOS 共用只读展示与刷新流程。支持定时拉取、手动刷新和取消订阅。首次支持滴答清单生成的清单 URL，并用标准 ICS 校验其他来源的兼容性。
- **同步规则**。每次以完整、成功解析的订阅快照更新镜像，使用 `UID` 和 `RECURRENCE-ID` 标识事件与重复实例。网络或解析失败时保留上次成功的数据并提示状态。订阅地址按凭据保护。服务端拉取复用 URL 安全校验，不跟随未经校验的重定向。
- **发布咕咕日历**。后续允许用户选择要共享的咕咕日历，生成可撤销的 HTTPS 订阅地址，供滴答清单等客户端订阅。订阅方只读，刷新频率由订阅方决定。发布前展示共享范围，撤销后旧地址停止提供数据。

## 5. 滴答清单接入方案

1. **在咕咕查看滴答任务**。用户在滴答清单生成指定清单的日历订阅 URL，再通过咕咕的「管理日历」添加。咕咕按连接定时拉取并支持手动刷新，以只读来源展示。订阅地址可能包含访问凭据，按连接凭据保护。拉取沿用外部 URL 安全校验，失败时保留上次成功的镜像。
2. **查询滴答已关联的第三方日程**。官方 MCP 提供 `list_calendar_accounts` 和 `query_calendar_events`，默认查询未来三个月，自定义范围单次最多三个月。公开日历工具仅提供查询。后续如需用 MCP 建立后台镜像，先验证事件标识、重复实例、删除和分页语义；优先直连咕咕已支持的日历源，避免重复订阅。
3. **在滴答清单查看或编辑咕咕日程**。只读展示可评估由咕咕提供日历订阅 URL。需要双向编辑时，可让两端连接同一个专用 Google 日历，复用滴答清单的 Google 双向集成。滴答侧会将事件映射成任务。咕咕首版只读镜像与单向写回规则仍适用，通过 Google 返回的编辑不会自动修改咕咕原生日程。滴答任务的创建和更新属于独立的任务同步能力，留待后续评估。

## 6. 文件落点

下表是实施计划，数据库迁移编号在落地时按仓库当前顺序分配。

| 路径 | 计划 |
| --- | --- |
| `packages/core/src/calendar/sync/` | 新增 `contracts.ts`、`service.ts`、`store.ts`、`providers/google.ts`、`providers/eventkit.ts` |
| `packages/core/src/calendar/index.ts`、`application/event-{create,update,delete}.ts` | 导出同步入口，接入原生日程的共享写回队列 |
| `packages/database/src/migrations/` | 新增共享日历同步迁移，登记到 `catalog.ts`，覆盖 SQLite 与 PostgreSQL |
| `apps/web-host/src/modules/calendar/` | 修改 `routes.ts`，新增 `sync/routes.ts`、`sync/google-oauth.ts`、`sync/runtime.ts`，复用现有 `publish.ts` |
| `apps/desktop/src/main/modules/calendar/sync/` | 新增 `runtime.ts`、`google-oauth.ts`、`eventkit/bridge.ts`、`eventkit/CalendarBridge.swift` |
| `apps/desktop/src/main/modules/workspaces/calendar.ts`、`packages/desktop-contracts/src/`、桌面 preload 与 macOS 打包配置 | 接入日历同步命令、桥接产物、权限描述和签名。macOS 13.5 与 14+ 分别验证权限路径 |
| `apps/ui/src/shared/api/calendar.ts`、`shared/composables/calendar/` | 增加同步 API 与 `useCalendarSync.ts`，调整 `useCalendarData.ts` |
| `apps/ui/src/shared/views/Calendar/components/`、`apps/ui/src/desktop/calendar/composables/useDesktopCalendar.ts` | 更新侧栏，新增 `CalendarConnectionsDialog.vue`，桌面接入统一列表和刷新逻辑 |

## 7. 交付顺序与验收

Web Host 通过 `GUGU_GOOGLE_CALENDAR_CLIENT_ID`、`GUGU_GOOGLE_CALENDAR_CLIENT_SECRET` 和 `GUGU_GOOGLE_CALENDAR_REDIRECT_URI` 启用 Google 接入。回跳地址配置为部署站点的 HTTPS `/calendar`，并在 Google OAuth 客户端登记相同地址。日历页面从浏览器地址读取 `code` 和 `state`，清理地址中的参数后，通过已登录会话提交给 `POST /api/v1/calendar/sync/google/complete`。OAuth 请求有效期为 10 分钟，同一个请求只能完成一次。

| 阶段 | 验收标准 |
| --- | --- |
| 1. Google 只读 | Web、Windows、macOS 能连接账户、选日历并显示事件。外部增删改自动反映到已打开页面。覆盖分页、游标失效、权限撤回、全天事件、夏令时和重复例外 |
| 2. Apple 只读 | macOS 安装版能申请权限、读取 iCloud 与本机日历。拒绝和撤回权限后界面可恢复。系统日历增删改能更新咕咕镜像 |
| 3. 原生日程写回 | 使用可写账户验证创建、更新、删除、离线重试、重启恢复、外部修改冲突和断开。界面及 Agent 发起的操作共用写回规则。一次创建重复执行后只保留一个外部副本 |
| 后续：通用 ICS 订阅 | 验证滴答清单国区和至少另一种来源的订阅链接。覆盖 HTTPS 和 webcal 链接、事件增删改、全天与时区、订阅失效后的状态提示、断开后的镜像清理，以及账号之间的访问隔离 |
| 后续：发布咕咕日历 | 用滴答清单订阅咕咕生成的地址，验证仅能读取共享范围内的事件，修改或删除在订阅方刷新后可见，撤销后旧地址无法继续读取 |

发布前确认 Google 授权范围和应用审核要求，使用真实授权账户验收各端入口。验证不同用户与连接不能互相读取、刷新或删除镜像，升级已有数据库后本地日程仍可正常读取和编辑。

## 8. 实施待办

以下进度按当前工作区源码核对。勾选代表已有代码或入口，真实账号和安装版的验收单列。

### P0：完成 Web Google 只读闭环

- [x] 共享层实现外部事件镜像、Google 分页和增量游标处理，以及游标失效后的重拉。迁移 `0059`、`0060` 已登记。
- [x] Web 已接入 Google OAuth 回跳、日历选择、手动刷新、断开及后台轮询。所选日期的外部日程已显示在侧栏。
- [x] Web 和桌面月视图、周视图及日期侧栏已接入外部日程。使用外部事件颜色和来源标识，提供只读详情，禁止拖动和删除。
- [ ] 验证外部日程在月周视图中的跨天、全天、时间轴布局及同步后刷新。重点验证 macOS 已打开页面能否即时读取变更后的镜像。
- [ ] 补齐上次成功时间、授权失效和重新授权流程，验证拉取失败时保留上次成功的镜像。
- [ ] 用真实 Google 账号验收增删改、分页、游标失效、重复例外、全天与时区、断开清理和跨账号隔离。

### P1：扩展桌面与订阅来源

Web 和桌面均已接入 ICS 订阅管理。Web 支持后台定时拉取，桌面在打开日历、回到前台或手动刷新时补拉。镜像覆盖过去 60 天至未来 300 天。macOS 已接入 EventKit 授权和日历选择，系统变更通知会重新拉取已选日历并更新本地镜像。真实 ICS 来源以及 macOS 安装版构建、权限和变更监听仍待实机验收。

- [x] Windows 和 macOS 已接入 Google OAuth、本地加密凭据、打开日历或回到前台补拉，以及手动同步。两端复用共享日历管理和展示。
- [x] Web 和桌面已接入通用 ICS 只读订阅，支持 HTTPS 和 `webcal://`、安全拉取、快照更新、手动刷新和取消订阅。Web 已接入后台定时刷新，桌面已接入前台补拉。
- [x] macOS 已接入 EventKit 权限申请、日历选择、事件读取和变更监听，系统变更触发本地镜像更新。
- [ ] 使用桌面 OAuth 客户端和真实 Google 账号验收 Windows 与 macOS 的授权回跳、凭据恢复和增量同步。
- [ ] 使用滴答清单及另一种真实 ICS 来源验收 Web 与桌面的添加、增删改、失效、重试及取消订阅。
- [ ] 在 macOS 安装版验收 iCloud 与本机日历、权限拒绝与撤回、变更监听和界面刷新。
- [x] Web 和桌面统一为 1 小时后台同步。共享任务协调器合并同一日历的并发请求，后台失败时退避。镜像提交后通过 Web 实时事件或桌面 IPC 刷新视图。
- [x] 咕咕的 `list_events` 合并当前用户的本地活动和已启用的 ICS 订阅镜像，适用于 Web、桌面和 IM 的现有工具入口。查询沿用同步周期，只读本地镜像。订阅活动标明订阅名称、订阅 ID 和只读状态，支持用 `subscription` 按名称或 ID 精确筛选。订阅 URL 和凭据不进入工具结果。
- [ ] 使用真实订阅验收 Web、桌面和 IM 的查询结果、来源筛选及取消订阅后的更新。
- [ ] 验收桌面退出时的任务清理和 macOS 系统事件触发的即时刷新。Google Webhook、ICS 条件请求与逐来源授权失效状态另行补齐。
- [ ] 重跑 Core、Web、桌面和 UI 的类型检查与构建。上次 Core 和桌面检查遇到 Agent Runner 类型错误，本轮视图接入尚待完整构建。

### 后续能力

- [ ] 实现原生日程单向写回，覆盖副本映射、重试、冲突和断开。
- [ ] 评估并实现可撤销的咕咕 ICS 发布链接。
- [ ] 验证 CalDAV 的授权、日历发现与增量同步，再确定支持的服务商。
- [ ] 验证滴答 MCP 查询的事件标识、分页、重复实例和删除语义，再决定是否用于后台镜像。

## 9. 参考

- [Google Calendar 增量同步](https://developers.google.com/workspace/calendar/api/guides/sync)
- [Google 桌面应用 OAuth](https://developers.google.com/identity/protocols/oauth2/native-app)
- [Apple EventKit 日历权限](https://developer.apple.com/documentation/eventkit/accessing-the-event-store)
- [Apple 第三方应用接入 iCloud](https://support.apple.com/en-us/121539)
- [滴答清单：在第三方日历中订阅滴答清单](https://help.dida365.com/articles/6950000444106080256)
- [滴答清单：订阅 URL 日历](https://help.dida365.com/articles/7190979764138541056)
- [滴答清单 MCP 工具列表](https://help.dida365.com/articles/7438132116019216384)
- [滴答清单更新日志：Google 日历双向集成](https://www.dida365.com/public/changelog/zh.html)
