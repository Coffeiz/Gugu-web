# @gugu/sandbox

这里维护跨端执行契约、授权校验、执行限额和平台实现。Core 负责命令分类与确认，Host 从可信身份、数据库和当前配置构造授权。前端、模型和服务配置均不能指定宿主路径、目录句柄或隔离后端。

各端直接使用 `@gugu/sandbox/contracts`、`@gugu/sandbox/policy`、`@gugu/sandbox/executor` 等导出。Core 的旧执行器转发入口已删除。

## 生产调用入口

| 调用方 | 授权与装配 | 执行边界 |
| --- | --- | --- |
| Web 及已验证 IM 主人的 Agent Shell | Web Host 的 `modules/agent/sandbox/snapshot.ts`、`agent/tools/shell/sandbox.ts` 和终端挂载计划 | 按当前会话和工作区授权的 Bubblewrap 命令 |
| 网页命令终端 | `modules/terminals/shell/command.ts` 和 `terminals/sandbox/bubblewrap.ts` | 与 Agent 共用命令执行器，显式断网优先 |
| 网页交互终端 | `modules/terminals/pty/runtime.ts` 和 `manager.ts` | Bubblewrap PTY，用户目录只读，复核终端归属、工作区和联网策略 |
| IM Harness 通用执行端口 | `startup/app.ts` 和 `server.ts` 经 `modules/im/gateway/bootstrap.ts`、`agent/resources.ts` 注入 `agent/execute.ts` | Core 的工具执行端口按 owner、会话、Run 和请求一次性授权。普通群成员不可借用主人授权。需要确认而未获确认的请求拒绝执行 |
| MCP stdio 测试连接及正式调用 | `modules/mcp/test-connection.ts` 和 `runtime.ts` 共用 `stdio-client.ts`、`sandbox.ts` | 仅该账号默认工作区，强制断网。服务关闭、账号停用或沙盒撤权后终止进程 |
| 桌面 | `src/desktop.ts`、`src/macos/` 和 `src/windows/` | 仅桌面装配 MXC SDK，macOS 用 Seatbelt，Windows 用 ProcessContainer |

路径相对 [Web Host 源码](../../apps/web-host/src/) 或本包。Web Host 原来的 Linux MXC 入口是 IM Harness 和 MCP stdio。命令终端、Agent Shell、交互 PTY 已使用 Bubblewrap。旧的 Linux MXC PTY 桥已移除。单独授权的系统 Shell 不属于沙盒能力，不能用作沙盒失败后的执行路径。远程 HTTP MCP 也不通过 stdio 启动器。

## Linux 唯一运行路径

- `src/linux/bubblewrap/readiness.ts` 校验 v2 运行根及父目录、服务身份和资源边界，分别实测命令、PTY、代理和 stdio。并发探测复用同一个结果，完成后最多缓存 30 秒。授权按实际请求复核。
- Web Host 的 `modules/sandbox/directory.ts` 逐层固定目录。所有挂载都需要已打开的目录描述符。子进程继承描述符，`bubblewrap.ts` 校验虚拟目标并按父子顺序挂载。宿主目录字符串不参与绑定。
- `resource-scope.ts` 统一启动命令、PTY 和 stdio，分别由原生 systemd scope 或容器资源限制约束。运行根只读，清空继承环境，隔离网络和进程，每次提供独立的 64 MiB 临时目录。命令和 stdio 在启动阶段就独占进程组，PTY 由原生启动器回收会话。这样即使在初始化期间关闭，也会一并终止等待启动信号的子进程。
- `egress.ts` 仅为获准的命令及 PTY 打开固定代理通道。代理不可用时拒绝联网，不能直连。MCP stdio 始终断网，不继承 Web 服务凭据、代理或用户自定义环境。
- `authorization.ts` 每秒最多发起一次复核，同一进程不会并发复核。授权失败或 5 秒未返回即撤权。Agent、IM 和终端命令结束时等待在途复核通过后再交付结果。各端口负责超时、取消、输出上限及进程释放。
- MXC 是本包开发依赖。桌面从自身依赖显式组装 SDK 和 `node-pty`。Web 发布暂存检查生产依赖和可选依赖，禁止把两者带进 Linux 运行时。

## 安装和回归

按 [部署说明](../../apps/web-host/deploy/bubblewrap/README.md) 安装 v2 运行根。旧运行根只允许安装器识别和备份，不支持继续执行。

```sh
corepack pnpm --filter @gugu/sandbox build
GUGU_BUBBLEWRAP_TEST_ROOTFS=/var/lib/gugu-sandbox/rootfs corepack pnpm --filter @gugu/sandbox test
node --test scripts/release/web-release.test.ts
```

Linux 隔离测试需要非 root 账号和真实运行根，未提供运行根会跳过相应测试。原生和容器要分别运行。宿主集成测试覆盖 IM 私聊及群聊身份、跨用户目录、MCP 连接与复用、管理员撤权和终端。详情见 [Web Host 测试](../../apps/web-host/tests/)。
