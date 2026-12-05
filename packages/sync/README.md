# @gugu/sync

咕咕 SaaS 与企业 WebHost 共用的桌面同步模块。企业 WebHost 使用自己的 PostgreSQL 和账号体系，桌面端按「服务器地址 + 账号」绑定本机工作区。

## 公开入口

| 入口 | 职责 |
| --- | --- |
| `@gugu/sync/protocol` | 项目同步能力版本、变更请求和拉取参数校验 |
| `@gugu/sync/projects` | 版本比较、幂等回执、增量拉取与删除快照 |
| `@gugu/sync/workspace` | 工作区版本、游标与回执，复用 Core 的日历、笔记和画布逻辑 |
| `@gugu/sync/task-notices` | 定时任务通知的入库、去重、保留及事件 |
| `@gugu/sync/preferences` | 通用设置字段校验及桌面同步字段范围 |
| `@gugu/sync/events` | 按已验证账号分发事件，连接复验与清理 |
| `@gugu/sync/postgres` | 企业 WebHost 初始化版本流水与项目写入捕获 |

宿主负责登录、鉴权、HTTP 接线和提交后发布。共享模块接收已验证的账号 ID。SaaS 沿用 `gugu_saas` 现有数据和迁移，企业 WebHost 将流水保存在独立的 `gugu_sync` schema。桌面项目数据写入与游标分配在同一事务完成。连接成功或重连后从已提交的游标补拉。

## 企业接入

WebHost 启动时在已初始化的 PostgreSQL 上安装项目同步对象。部署数据库角色需要相应建表及相关业务表的触发器权限。桌面通过 `GET /api/v1/sync/capabilities` 识别 `projects: 1`，用户在个人设置授权后使用现有项目同步协议。桌面构建可用 `VITE_GUGU_CLOUD_ORIGIN` 预设咕咕云地址。未配置时云端选项显示地址输入框，企业选项始终接受用户提供的地址。企业宿主声明 `projects`、`workspace`、`taskNotices` 和 `preferences` 能力。已有桌面会话需要重新登录，取得附带设备身份的凭据后可授权日历、普通笔记、画布和定时任务通知。任务仍由桌面执行，同步授权后生成的通知，已生成的历史通知留在原端。企业 WebHost 中带附件的项目改名、改起始日期或移入回收站，以及回收站项目恢复，通过企业 Web 页面操作，桌面会接收结果。

## 通用设置

桌面连接支持 `preferences: 1` 的企业 WebHost 后，通过 `/api/v1/preferences?sync=1` 读取及保存账号偏好。首次连接只补齐 WebHost 缺失的字段，时区沿用企业账号资料。WebHost 网页继续使用现有设置接口。保存后发出账号 SSE 通知，接收端通过 API 补读，设置同步没有定时轮询。网页有 Redis 时沿用实时频道，未配置 Redis 时从同一个网页实时入口接收 PostgreSQL 账号事件。明暗模式和主题只在网页端同步。

## 维护与验证

- 兼容变更保留已有客户端的字段、回执和冲突语义。新增能力用独立版本字段声明。
- 企业 WebHost 验证时，先构建 WebHost 和 Core，在隔离 PostgreSQL 上运行 WebHost 迁移，再启动连接临时 Redis 的企业 Host。设置 `GUGU_ENTERPRISE_SYNC_TEST_ORIGIN` 和 `GUGU_WEBUI_DATABASE_URL`，运行 `corepack pnpm --filter gugu-desktop exec vitest run tests/enterprise-project-sync.e2e.test.ts`。测试仅接受回环地址及 `/tmp/gugu-enterprise-db.*` 下的临时 PostgreSQL socket，并自行创建临时桌面 SQLite。
- 企业端到端测试验证网页登录、桌面登录、项目和工作区双向提交、画布卡片、通知完整文本和已读回传、两端 SSE、通用设置双向更新、匿名请求拒绝及设备会话撤销。
- 已有 SaaS 库的验证沿用 SaaS 仓库的项目同步端到端脚本。
