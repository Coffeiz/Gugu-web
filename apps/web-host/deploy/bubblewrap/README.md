# Web Host 的 Linux 沙盒

Linux Web Host 使用 Bubblewrap、独立的只读运行根和资源限制。Agent Shell、网页命令及 PTY、IM Harness、MCP stdio 统一使用 [共享沙盒包](../../../../packages/sandbox/README.md)。默认断网。Linux 不安装 MXC SDK。

## Docker 一体化镜像

一体化镜像默认在 Web 容器内启用断网执行，不需要额外沙盒容器、Docker 套接字或特权模式。需要 Linux 用户命名空间、私有 cgroup v2 视图和可用的交换空间限制。单独运行镜像而未配置这些限制时，沙盒拒绝执行。

如果 Docker 启用了 AppArmor，默认策略会阻止沙盒挂载。管理员审核后在 Docker 宿主机从仓库根目录执行一次：

```sh
sudo install -m 0644 apps/web-host/deploy/bubblewrap/docker.apparmor /etc/apparmor.d/gugu-web
sudo apparmor_parser -r /etc/apparmor.d/gugu-web
```

在 `docker run` 的镜像名之前增加 `--security-opt no-new-privileges --security-opt seccomp=./apps/web-host/deploy/bubblewrap/seccomp.json --cgroupns private --pids-limit 512 --memory 2g --memory-swap 2g --cpus 2`。使用 AppArmor 时另加 `--security-opt apparmor=gugu-web`。

已有容器需要重建才能应用这些参数。先备份并记录原有的 `/data`、`/config` 卷名，停机后复用原卷，避免两个实例同时访问数据库。

启动后在管理后台查看隔离检查，或按 Web 服务的实际权限运行以下命令。分别检查命令 `supported`、交互终端 `ptySupported`、标准流服务 `stdioSupported` 和代理通道 `proxyEnforcement`。失败时检查主机限制，禁止关闭隔离来绕过检查。显式设置 `GUGU_BUBBLEWRAP_ROOTFS=` 可禁用沙盒。

```sh
docker exec -w /app/apps/web-host gugu-web setpriv --bounding-set=-all --no-new-privs --reuid=node --regid=node --clear-groups node --input-type=module -e '
  import { resolveBubblewrapRootfs, isolatedShellReadiness } from "@gugu/sandbox/linux/readiness"
  const status = await isolatedShellReadiness(resolveBubblewrapRootfs(process.env))
  console.log(status)
  if (!status.supported || !status.ptySupported || !status.stdioSupported || !status.proxyEnforcement) process.exitCode = 1
'
```

按上述参数运行时，容器内数据库、缓存、Web 服务和所有沙盒共享 2 CPU、2 GiB 内存、512 个进程或线程，无额外交换空间。命令和 PTY 各限制 256 MiB 虚拟地址空间，MCP stdio 为适应 V8 的地址预留单独限制为 1 GiB，Node 禁用 JIT 并设置 96 MiB 老生代上限。各进程限制 1024 个文件描述符，物理内存仍受容器统一限制。沙盒内的 /proc 为空，依赖进程信息的程序可能无法使用。需要每次执行独立资源配额时使用原生部署。

容器策略改自 [Moby profiles](https://github.com/moby/profiles/tree/a0fa70805f742f7da15b367770d802ea2a86c68b)，在默认 seccomp 策略末尾增加用户命名空间、挂载、切换根目录和设置主机名的规则，配合专用 AppArmor 策略。一体化入口需要权限初始化数据库，启动 Web 服务时通过 setpriv 切换到普通用户、清空能力边界集并禁止提权。Bubblewrap 完成挂载后再为用户命令加载第二层过滤器，阻止创建或加入其他命名空间。

## 原生 Linux

部署要求包括 cgroup v2、可用的 systemd 用户服务，以及支持 `--bind-fd`、`--ro-bind-fd`、`--disable-userns` 的 Bubblewrap。Web Host 应以专用非 root 账号运行。确保该账号对应的 systemd 用户服务在 Web Host 启动时可用，并能为 scope 设置 CPU、内存、交换空间及进程数上限。

在原生 Linux 部署机上安装支持 `--bind-fd`、`--ro-bind-fd`、`--disable-userns` 的 `/usr/bin/bwrap`，以及 `debootstrap`、`debian-archive-keyring`、C 编译器、C 库头文件和由 root 安装的独立 Node 26。Node 文件及父目录必须由 root 所有，组和其他用户不可写。以下步骤由管理员在部署机上执行一次，普通用户无需 sudo。

```sh
sudo sh apps/web-host/deploy/bubblewrap/install.sh
```

已有实例请先停止使用运行根的服务，执行下面的升级，再启动新版 Web Host。Docker 部署直接重建镜像和容器，无需改动数据卷。

```sh
sudo sh apps/web-host/deploy/bubblewrap/install.sh --upgrade
```

安装器只认可已知标记。v1 仅用于识别和备份，Web Host 只接受 v2。升级在临时目录构建并验证新根，换入时保留带时间戳的旧目录。重复安装会保留 v2。找不到 Node 时可通过 `sudo GUGU_SANDBOX_NODE=/usr/local/bin/node sh apps/web-host/deploy/bubblewrap/install.sh --upgrade` 指定可信二进制。更新运行根中的 Node 或系统依赖时同样使用升级命令。

运行根由签名校验后的 Debian 包和独立的 Node 组成，包含 Bash、Perl、Python 3 标准库和所需动态库。安装时在新根内以非特权身份试运行各解释器。原生部署每个进程组用独立的 systemd scope，限 1 CPU、256 MiB 物理内存和 64 个任务，禁止交换。首次启动前创建业务所需的用户工作区及个人、项目文件目录。

在开启 AppArmor 非特权用户命名空间限制的系统上，可使用发行版的 Bubblewrap 配置，或由管理员审核并安装本目录的可执行文件专用配置。先确认 `/usr/bin/bwrap` 没有绑定另一份 AppArmor 配置。确认后从仓库根目录安装并加载配置，保留系统全局限制。

```sh
sudo install -m 0644 apps/web-host/deploy/bubblewrap/apparmor.profile /etc/apparmor.d/gugu-bubblewrap
sudo apparmor_parser -r /etc/apparmor.d/gugu-bubblewrap
```

Linux Web Host 默认探测 `/var/lib/gugu-sandbox/rootfs`，默认断网，终端策略默认为「自动」。自定义根目录可用 `GUGU_BUBBLEWRAP_ROOTFS` 覆盖，显式留空可关闭这条运行路径。升级前检查已保存的 `sandbox.network_profile`，已配置 `egress` 的实例在探测通过后会启用代理，即使上游地址留空。需要保持断网时选择 `none`。服务账号必须能读取整个运行根。运行根和各级父目录必须是 root 持有的真实目录，组和其他用户不可写。缺少受信任运行根时拒绝沙盒执行。

Agent 的 `scope=system` 默认关闭。原生 Linux 启用前还需确认服务账号的用户会话 D-Bus 可用（Debian 可安装 `dbus-user-session`）。用该账号执行 `systemd-run --user --quiet --pipe --wait --collect --expand-environment=no -- /usr/bin/true` 检查此项，普通沙盒的 scope 探测不覆盖系统服务启动。只有管理员设置 `AGENT__SHELL_SYSTEM_ENABLED=true`、当前用户开启对应偏好，并确认本次命令后，才会以 Web Host 服务账号权限在服务所在环境运行。这项权限只适合有权访问该服务账号可读数据的受信任用户。用户交互式终端继续运行在 Bubblewrap 中。

在该服务账号下验证真实 Linux 后端。测试只会使用临时工作目录。

```sh
corepack pnpm --filter @gugu/sandbox build
GUGU_BUBBLEWRAP_TEST_ROOTFS=/var/lib/gugu-sandbox/rootfs \
  node --test packages/sandbox/tests/linux/isolated-execution.test.ts
```

### 管理员控制的沙盒代理

在管理后台选择 **Shell 沙盒 → 网络策略 → 受控联网**，选择后立即保存。原生与容器都内置代理，只允许公网 HTTP 80 和 CONNECT 443。连接前检查全部 DNS 结果并固定目标 IP。回环、内网、宿主接口地址以及混合解析均拒绝。CONNECT 是透明隧道，不解密内容。需要阻止外发数据时应选择断网。

- **测试联网** 会使用已保存的出站配置连接 example.com 并校验 TLS 证书。测试不改变网络授权。通道就绪只说明本地隔离检查通过。
- **高级设置** 可配置无凭据的本机回环 HTTP(S) 上游。容器中的回环地址指向当前容器。上游须支持向数字 IP 的 80、443 端口建立 CONNECT。上游不可用时请求失败，不自动改用其他出口。清空地址并保存可恢复内置模式。
- 仅支持使用 HTTP 代理的客户端。禁止直连，不提供独立 UDP 或 DNS 访问。访问失败时先确认程序读取代理环境变量，再检查目标端口、宿主 DNS 和上游限制。

普通网页命令默认跟随管理员策略，显式 `network: none` 保持断网。交互终端和获授权的站内、IM Agent Shell 复用同一通道。管理员停用联网或更换代理时，运行中的授权复查会终止原会话或命令。单独授权的 system Shell 和强制断网的 MCP stdio 不受此开关控制。

运行根需包含 Debian 的 perl-base 和 Bash。每次执行保留独立网络命名空间，仅挂载该进程的 Unix 套接字。沙盒内的回环监听器通过该套接字连接实例内置代理。支持 HTTP(S) 代理环境变量的程序可以使用此通道，未使用代理的直连请求仍然失败。启动探测检查回环目标是否返回拒绝，不访问公网。通道不可用时不得降级直连，可在后台恢复断网。

### MCP stdio

测试连接与实际调用执行同一套检查。管理员需启用 MCP 和沙盒，账号须有效，默认工作区必须存在。服务从该账号的 `/workspace/default` 启动，仅此目录可持久写入。提前把脚本和依赖放入默认工作区，例如运行 `node server.cjs` 或 `python3 -B server.py`。运行根不提供宿主的全局包、npm 或 npx。保持标准输出用于协议消息。

stdio 不使用管理员代理，始终禁用联网。连接数、每用户会话数和空闲回收仍由 MCP 设置控制。关闭 MCP 或沙盒、停用账号后，已启动的服务也会撤权退出。
