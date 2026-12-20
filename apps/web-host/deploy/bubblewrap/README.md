# Web Host 的 Linux 沙盒

Agent Shell、IM Harness、网页终端和 MCP stdio 共用[同一个执行器](../../../../packages/sandbox/README.md)。Bubblewrap 为每次执行挂载只读 Debian 12 根、私有临时目录和授权工作区。**默认断网**，无需给每个用户安装系统或代理。Linux 不依赖 MXC。

| 部署方式 | 运行环境来自哪里 | 管理员需要做什么 |
| --- | --- | --- |
| [一体化 Docker](#一体化-docker) | Web 镜像内含独立根、数据库和缓存 | 首次安装检查宿主机策略，保留两个持久卷 |
| [原生 Linux](#原生-linux) | 安装时在本机构建独立根 | 准备 Bubblewrap 和 systemd 用户服务，工具更新时重建 |

两种方式都使用工具清单 `packages/sandbox/native/linux/rootfs/packages.txt`和封装脚本 `packages/sandbox/native/linux/rootfs/prepare.sh`。内含 Node 26、npm、Python 3、pip、venv、Pillow、Matplotlib、中文字体、FFmpeg、PDF 工具、SQLite、Git、curl、jq、ripgrep 和常用压缩工具。保留软件转码。镜像构建时合并相同文件，不在启动时下载或解压运行根。

## 一体化 Docker

在对应版本的仓库根目录按[快速部署](../../../../docs/quick-deploy.md)准备配置。安装器只用于新实例。需要支持原始格式环境文件的 Compose、Linux 用户命名空间、seccomp 以及可限制 CPU、内存、交换空间和进程数的 cgroup v2。无需特权容器、额外能力、宿主网络或 Docker 套接字。

```sh
sh apps/web-host/deploy/install.sh --check
sh apps/web-host/deploy/install.sh
```

- `--check` 仅检查平台和 Compose 配置。实际能力以启动后的隔离检查为准。安装时默认从源码构建，指定已拉取的 `GUGU_IMAGE` 可直接使用镜像。
- 在启用 AppArmor 的 Docker 宿主机审核[专用策略](docker.apparmor)。安装器可能请求管理员权限，安装并加载 `gugu-web`。遇到已有不同策略会中止，保留原文件。远程 Docker 需要在实际宿主机上操作。
- 只用网页时可执行 `sh apps/web-host/deploy/install.sh --web-only`。基础配置明确关闭运行根。平台缺少必要限额时也只启动 Web。沙盒自检失败时安装器报告错误并保留 Web 服务，排查后再重建。
- 使用 NAS 等图形化管理工具时，按 Compose 沙盒配置 `compose.yaml`设置私有 cgroup、资源上限和专用 seccomp，启用禁止提权。在使用 AppArmor 的系统上同时指定 AppArmor 配置 `compose.apparmor.yaml`。仅拉取镜像无法改变宿主策略。

### 重建与回滚

先停止写入，按[备份与恢复](../../../../docs/ops/deploy.md#升级备份与恢复)备份 `/data` 和 `/config`。核对项目名、`GUGU_DATA_VOLUME`、`GUGU_CONFIG_VOLUME`、`GUGU_ENV_FILE`、端口及目标镜像，保留原配置与密钥。不要让两个实例同时连接同一数据卷。以下示例使用已拉取的镜像及已安装的专用策略。

```sh
set -- --env-file /dev/null -f compose.yaml -f apps/web-host/deploy/bubblewrap/compose.yaml
# 仅启用 AppArmor 的主机追加这一行
set -- "$@" -f apps/web-host/deploy/bubblewrap/compose.apparmor.yaml
docker compose "$@" config --quiet
docker compose "$@" up -d --no-build --wait
```

源码构建改用 `--build`。应用、隔离策略和运行根随镜像一起更新。回滚时使用原镜像及其配套策略，数据库已迁移时恢复相同版本的备份。不要删除原卷或手动修改数据库版本。

### 资源与进程

数据库、缓存、Web 及所有沙盒共享 2 CPU、2 GiB 内存、512 个进程或线程，无额外交换空间。每个命令、PTY 和 MCP 子进程最多使用 1 GiB 虚拟地址空间、256 MiB 数据段和 1024 个文件描述符。Node 禁用 JIT，老生代上限 96 MiB。沙盒内 `/proc` 为空，依赖进程视图的工具可能不可用。需要逐次执行的独立内存和 CPU 配额时选择原生部署。

容器策略改自 [Moby profiles](https://github.com/moby/profiles/tree/a0fa70805f742f7da15b367770d802ea2a86c68b)。入口初始化挂载并切换到普通服务账号，清空能力边界集并禁止提权。外层 seccomp 允许 Bubblewrap 建立隔离，内层过滤器阻止用户命令创建或加入其他命名空间。

## 原生 Linux

以专用非 root 账号运行 Web Host。准备 cgroup v2、可用的 systemd 用户服务和用户会话总线。确认 `/usr/bin/bwrap` 支持 `--bind-fd`、`--ro-bind-fd`、`--disable-userns`。每个沙盒 scope 限 1 CPU、256 MiB 物理内存、64 个任务，禁止交换。

在 Debian 或 Ubuntu 上按需安装 `bubblewrap util-linux debootstrap debian-archive-keyring binutils gcc libc6-dev ca-certificates dbus-user-session`。准备由 root 管理的 Node 26 及发行版自带的完整 npm。安装器会校验路径归属和权限，拒绝从个人目录取用全局包。若管理员的 PATH 已包含两者，可省略下例的环境变量。

```sh
sudo env GUGU_SANDBOX_NODE=/opt/node/bin/node GUGU_SANDBOX_NPM=/opt/node/bin/npm \
  sh apps/web-host/deploy/bubblewrap/install.sh
```

首次安装从签名的 Debian 软件源构建，在临时目录完成工具自检后切换到 `/var/lib/gugu-sandbox/rootfs`。镜像源可用 `DEBIAN_MIRROR` 指定，需同时提供 Debian 与安全更新仓库。再次运行保留当前版本的根并安装 PTY 启动器。仅安装或升级需要管理员权限。

**升级**前停止 Web Host，确保有空间同时存放新旧两份根。在同一命令末尾加 `--upgrade`，安装器保留带时间戳的旧根。切换失败会尝试恢复原目录。启动服务并验证所有入口后再决定是否清理备份。**回滚**时停服，保留新根，将旧根移回标准路径，并恢复匹配的应用、启动器和配置。不要更改版本标志绕过检查。

启用 AppArmor 用户命名空间限制的系统，优先使用发行版为 Bubblewrap 提供的策略。确认没有其他策略绑定 `/usr/bin/bwrap` 后，管理员可审核并安装[专用配置](apparmor.profile)，保留系统全局限制。

```sh
sudo install -m 0644 apps/web-host/deploy/bubblewrap/apparmor.profile /etc/apparmor.d/gugu-bubblewrap
sudo apparmor_parser -r /etc/apparmor.d/gugu-bubblewrap
```

## 文件与系统权限

普通沙盒的系统文件来自只读运行根。每次分配私有的 64 MiB `/tmp`，仅通过目录句柄挂载获准的工作区、个人或项目文件。不会映射宿主根、家目录、业务目录或服务凭据。交互终端始终受沙盒限制。

`scope=system` 默认关闭。管理员启用 `AGENT__SHELL_SYSTEM_ENABLED=true`、用户允许且本次系统执行获得授权后，才可按服务账号权限访问服务环境及其网络。该账号可能读取其他用户的数据，仅向可信管理员开放。容器内范围止于本容器及其已挂载的卷，不能借此访问 Docker 宿主根。系统执行独立授权，沙盒失败时禁止自动切换。

原生系统执行依赖用户会话总线，可用服务账号运行 `systemd-run --user --quiet --pipe --wait --collect --expand-environment=no -- /usr/bin/true` 检查。容器系统执行需要服务账号降权、容器限额和专用策略均生效。

## 验证与排查

管理后台的 **Shell 沙盒** 页分别显示命令、交互终端、标准流和代理通道的检查结果。网页健康检查只反映服务就绪。使用上面的 Compose 参数，可按实际服务权限复验四项能力。

```sh
docker compose "$@" exec -T -w /app/apps/web-host web setpriv --bounding-set=-all --no-new-privs --reuid=node --regid=node --clear-groups node --input-type=module -e '
  import { isolatedShellReadiness, resolveBubblewrapRootfs } from "@gugu/sandbox/linux/readiness"
  const status = await isolatedShellReadiness(resolveBubblewrapRootfs(process.env))
  console.log(status)
  if (!(status.supported && status.ptySupported && status.stdioSupported && status.proxyEnforcement)) process.exitCode = 1
'
```

原生部署从仓库根目录以服务账号执行。隔离测试使用临时工作区。

```sh
corepack pnpm --filter @gugu/sandbox build
GUGU_BUBBLEWRAP_TEST_ROOTFS=/var/lib/gugu-sandbox/rootfs \
  node --test packages/sandbox/tests/linux/isolated-execution.test.ts
```

## 管理员控制的沙盒代理

在管理后台选择 **Shell 沙盒 → 网络策略 → 受控联网**，选择后立即保存。原生与容器都内置代理，只允许公网 HTTP 80 和 CONNECT 443。连接前检查全部 DNS 结果并固定目标 IP。回环、内网、宿主接口地址以及混合解析均拒绝。CONNECT 是透明隧道，不解密内容。需要阻止外发数据时应选择断网。

- **测试联网** 会使用已保存的出站配置连接 example.com 并校验 TLS 证书。测试不改变网络授权。通道就绪只说明本地隔离检查通过。
- **高级设置** 可配置无凭据的本机回环 HTTP(S) 上游。容器中的回环地址指向当前容器。上游须支持向数字 IP 的 80、443 端口建立 CONNECT。上游不可用时请求失败，不自动改用其他出口。清空地址并保存可恢复内置模式。
- 仅支持使用 HTTP 代理的客户端。禁止直连，不提供独立 UDP 或 DNS 访问。访问失败时先确认程序读取代理环境变量，再检查目标端口、宿主 DNS 和上游限制。

普通网页命令默认跟随管理员策略，显式 `network: none` 保持断网。交互终端和获授权的站内、IM Agent Shell 复用同一通道。管理员停用联网或更换代理时，运行中的授权复查会终止原会话或命令。单独授权的 system Shell 和强制断网的 MCP stdio 不受此开关控制。

联网代理依赖 Perl 和 Bash。每次执行保留独立网络命名空间，仅挂载该进程的 Unix 套接字。沙盒内的回环监听器通过该套接字连接实例内置代理。支持 HTTP(S) 代理环境变量的程序可以使用此通道，未使用代理的直连请求仍然失败。启动探测检查回环目标是否返回拒绝，不访问公网。通道不可用时不得降级直连，可在后台恢复断网。

## MCP stdio

测试连接与实际调用执行同一套检查。管理员需启用 MCP 和沙盒，账号须有效，默认工作区必须存在。服务从该账号的 `/workspace/default` 启动，仅此目录可持久写入。提前把脚本和依赖放入默认工作区，例如运行 `node server.cjs` 或 `python3 -B server.py`。运行根内提供 npm 和 npx，所需依赖须预先备好，不继承用户家目录中的全局包。保持标准输出用于协议消息。

stdio 不使用管理员代理，始终禁用联网。连接数、每用户会话数和空闲回收仍由 MCP 设置控制。关闭 MCP 或沙盒、停用账号后，已启动的服务也会撤权退出。
