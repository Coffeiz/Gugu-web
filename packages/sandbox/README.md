# @gugu/sandbox

咕咕的命令、交互终端和 MCP 本地服务共用这个包。**Linux Web Host 统一使用 Bubblewrap**，macOS 和 Windows 桌面端通过 MXC 使用系统隔离能力。

[安装与升级](../../apps/web-host/deploy/bubblewrap/README.md) · [各入口权限](#各入口权限) · [排查与验证](#排查与验证) · [迁移方案](../../docs/prds/completed/%5B已完成%5DPRD-SANDBOX-2-Linux沙盒运行环境迁移.md)

## 架构

Core 负责命令分类和用户确认。宿主根据登录身份、会话授权和管理员设置决定能执行什么。共享包按授权启动进程、限制资源并回收进程。

```mermaid
flowchart TB
  agent["Web / IM 会话"] --> core["Core · 命令分类与确认"]
  core --> host["Web Host · 校验身份与授权"]
  term["网页终端"] --> host
  mcp["MCP stdio"] --> host
  host --> linux["Bubblewrap · Linux"]
  desktop["桌面宿主"] --> sdk["MXC"]
  subgraph shared["@gugu/sandbox"]
    linux --> files["只读 Debian 根 · 独立临时目录 · 授权工作区"]
    linux --> cmd["命令"]
    linux --> pty["交互 PTY"]
    linux --> stdio["标准流服务"]
    sdk --> mac["macOS · Seatbelt"]
    sdk --> win["Windows · ProcessContainer"]
  end
  cmd --> net["默认断网 · 授权后走内置受控代理"]
  pty --> net
  stdio --> offline["始终断网"]
```

模型、前端和 MCP 服务配置不能指定宿主挂载路径、目录句柄或隔离后端。沙盒不可用时拒绝执行。显式授权的系统 Shell 和远程 HTTP MCP 分别有独立入口，不参与沙盒故障恢复。

## 各入口权限

| 入口 | 可以访问的内容 | 关键检查 |
| --- | --- | --- |
| Web 主会话 Shell | 默认个人目录，绑定后从工作区开始 | 管理员控制本人文件访问，持久写入走 Core 审批，无需单独授权会话 |
| 已验证 IM 主人的 Shell | 按该会话授权的目录 | 校验主人身份与会话授权，不继承网页访问范围 |
| IM Harness 通用执行 | 本次请求获准使用的目录 | 绑定账号、会话、Run 和请求，授权仅用一次。普通群成员不能借用主人授权 |
| 网页命令终端 | 终端挂载计划允许的目录 | 终端归属和文件权限，显式断网优先 |
| 网页交互终端 | 用户目录只读，工作区按授权挂载 | 运行中复核归属、工作区和联网策略 |
| MCP stdio 测试连接与正式调用 | 仅该账号的默认工作区 `/workspace/default` 可持久写入 | 不继承宿主凭据、代理或自定义环境。停用账号、关闭服务或撤权会结束进程 |

## 一次 Linux 执行

1. **检查环境**。检查独立根的版本、归属、固定标识和资源限制，分别实测命令、PTY、代理及标准流。并发检查合并，结果最多缓存 30 秒。每个请求仍须单独授权。
2. **固定目录**。宿主逐层打开获准目录，拒绝符号链接。子进程继承目录描述符，按父目录、子目录的顺序挂载。
3. **启动进程**。以独立 Debian 目录为只读根，每次分配私有的 64 MiB 临时目录。原生部署用 systemd scope，容器部署检查 cgroup 限额。受控联网共用每个实例的内置代理，通道不可用时拒绝联网。
4. **复核和回收**。授权复核每秒最多一次，不并发，超过 5 秒按撤权处理。命令返回前等待在途复核结束。命令和标准流使用独立进程组，PTY 由原生启动器回收会话。

## 运行环境

原生安装和一体化镜像都从同一份工具清单 `native/linux/rootfs/packages.txt`构建 Debian 12 根，使用统一封装脚本 `native/linux/rootfs/prepare.sh`安装 Node 26、npm 和字体，检查绘图、转码及文件工具。镜像在构建时合并内容相同的只读文件。启动时无需解压、下载或另起容器。

命令看到的系统版本来自这个目录。普通沙盒不映射宿主根、家目录、服务配置或业务目录。只有明确授权的 `scope=system` 才能按 Web 服务账号权限访问服务所在环境，Docker 部署时该范围止于容器。

## 排查与验证

先在管理后台查看沙盒诊断。按[部署说明](../../apps/web-host/deploy/bubblewrap/README.md)准备运行根和 PTY 启动器。运行根缺失或版本不匹配时停止执行，升级时保留旧版备份。

| 现象 | 优先检查 |
| --- | --- |
| 所有入口不可用 | 服务是否以非 root 账号运行，运行根是否可信，AppArmor 和资源限额是否就绪 |
| 普通命令可用，交互终端不可用 | PTY 启动器、终端开关和工作区权限 |
| 仅受控联网失败 | 内置通道探测、可选上游、目标解析结果和该请求的断网要求 |
| MCP 测试连接失败 | 默认工作区、沙盒内的 Node 和 Python 3、工作区内的脚本与离线依赖 |

在仓库根目录执行以下命令。Linux 隔离测试需要非 root 账号和已安装的运行根，未指定测试根时跳过真实隔离用例。原生与容器环境分别验证。

```sh
corepack pnpm --filter @gugu/sandbox build
GUGU_BUBBLEWRAP_TEST_ROOTFS=/var/lib/gugu-sandbox/rootfs corepack pnpm --filter @gugu/sandbox test
node --test scripts/release/web-release.test.ts
```

设置 `GUGU_STANDALONE_TEST_IMAGE` 后，发布测试还会实际启动完整镜像并验证重启持久化。

## 代码入口

- **共享契约**直接从 `@gugu/sandbox/contracts`、`@gugu/sandbox/policy` 和 `@gugu/sandbox/executor` 导入。
- **Linux** 的[执行器与诊断](src/linux/bubblewrap/)集中维护授权复核、启动、联网和资源限制。宿主负责[固定目录](../../apps/web-host/src/modules/sandbox/directory.ts)。
- **会话与终端**从 [Agent 授权快照](../../apps/web-host/src/modules/agent/sandbox/snapshot.ts)、[IM 执行端口](../../apps/web-host/src/modules/im/gateway/agent/execute.ts)、[网页终端](../../apps/web-host/src/modules/terminals/)以及 [MCP 启动器](../../apps/web-host/src/modules/mcp/sandbox.ts)进入。
- **桌面**在[平台入口](src/desktop.ts)选择实现，由[桌面打包脚本](../../apps/desktop/scripts/build/prepare-mxc.ts)组装 SDK。MXC 仅为本包开发依赖。[Web 发布暂存](../../scripts/release/stage-web.ts)禁止生产依赖引入 MXC SDK 和 node-pty。

## Linux 受控联网

在管理后台的 **Shell 沙盒 → 网络策略** 选择 **受控联网** 即可使用，默认断网。切换策略或更新上游后，旧授权会在运行中复查。MCP stdio 始终断网。

沙盒内的程序通过 HTTP 代理环境变量访问私有通道。宿主只允许公网 HTTP 80 和 CONNECT 443。内置代理检查全部解析结果，拒绝内网、回环、宿主接口地址和公私混合结果，按核验后的 IP 建立连接。CONNECT 不检查隧道内容，不能用来限制传输的数据。原生和容器部署都不需要另开监听端口。

可选上游的要求、联网测试和故障定位见[部署说明](../../apps/web-host/deploy/bubblewrap/README.md)。设计与验收标准见[内置受控出站代理 PRD](../../docs/prds/completed/%5B已完成%5DPRD-SANDBOX-1-内置受控出站代理.md)。
