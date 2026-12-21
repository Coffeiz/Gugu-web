# 咕咕共享前端

浏览器工作台和 Electron 渲染进程共用 Vue 组件、业务视图与交互逻辑。先看[前端架构](../../docs/frontend/ARCHITECTURE.md)，再按运行环境选择入口。

| 入口 | 职责 |
| --- | --- |
| [共享层](src/shared/) | 项目、文件、Agent 会话等视图与通用交互 |
| [Web](src/web/) | 浏览器入口、服务端访问和管理后台 |
| [桌面](src/desktop/) | Electron 渲染层、独立窗口与桌面能力适配 |

共享组件通过宿主接口使用文件、账号和窗口能力。桌面特权操作由主进程校验，Web 请求由服务端验证身份。修改共享行为时应覆盖两端，特别检查账号切换与资源授权。

在仓库根目录执行 `corepack pnpm dev:web` 启动浏览器前端，配套服务见 [Web Host](../web-host/README.md)。原生窗口、系统拖放和 IPC 需通过[桌面应用](../desktop/README.md)验证。

执行 `corepack pnpm --filter ./apps/ui run typecheck` 和 `corepack pnpm --filter ./apps/ui run test:run` 检查类型和组件行为。更多入口见[测试指南](../../docs/frontend/TESTING.md)。
