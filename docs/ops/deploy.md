# Web Host 一体化部署

> 脚本安装适用于同时包含 `compose.yaml` 和 `apps/web-host/deploy/install.sh` 的版本。缺少任一文件时，请使用同版本镜像，按下方 NAS 说明手动创建单个容器。

2.0 使用单个容器运行 Web Host、管理后台、PostgreSQL 19 和 Redis。启动程序准备挂载，以独立账号运行各服务，迁移成功后启动应用。仅发布 TCP 9595。镜像包含独立的 Debian 工具环境。[首次安装器](../quick-deploy.md)会检查并配置[沙盒限制](../../apps/web-host/deploy/bubblewrap/README.md)。手动创建容器时需自行设置这些限制。

[文档导航](../OVERVIEW.md) · [首次安装](../quick-deploy.md) · [English](deploy_en.md)

## 镜像与平台

从[发布记录](https://github.com/Coffeiz/gugu-workspace/releases)选择包含 Web Host 的版本。将下面的 `vX.Y.Z` 换成实际标签，保留开头的 `v`。[发布流程](../../.github/workflows/docker-release.yml)向 GHCR 和 `docker.io/coffeiz/gugu-web` 推送同一多架构索引。仅发布桌面端时没有对应镜像。部署前核对镜像摘要与 Cosign 签名。

```sh
export GUGU_IMAGE='ghcr.io/coffeiz/gugu-web:vX.Y.Z'
docker pull "$GUGU_IMAGE"
```

Docker 自动选择 Linux amd64 或 arm64。Windows 和 macOS 使用 Linux 容器。离线 NAS 可先在联网设备执行 `docker pull --platform linux/arm64 "$GUGU_IMAGE"`，x86-64 设备改用 `linux/amd64`。再执行 `docker image save -o gugu-web.tar "$GUGU_IMAGE"`，传输后校验并导入 NAS。这个归档由操作者导出，无需从桌面版附件中查找。

Compose 配置 `compose.yaml`默认只向本机发布端口，使用命名卷 `gugu-data` 和 `gugu-config`。NAS 手动创建时选择可信的监听地址。若网页正常而终端不可用，先在后台核对用户命名空间、cgroup v2 限额、seccomp 和 AppArmor。不要通过特权模式或挂载 Docker 套接字绕过隔离。

## Docker 环境变量

**新装并使用管理后台，只需设置 `ADMIN_PASSWORD`。** 飞牛等 NAS 在「高级设置 → 环境变量」逐项填写。命令行部署按[环境变量模板](../../.env.example)准备 `.env`，每行写一项 `名称=值`，可自行追加模板中未列出的可选项。内置 PostgreSQL 和 Redis 由容器管理，无需填写数据库地址或端口。

| 容器变量 | 镜像默认值 | 什么时候需要改 |
| --- | --- | --- |
| `ADMIN_PASSWORD` | 空 | 为管理员设置独立强密码。全新安装留空无法登录后台，旧实例可能沿用历史密码。 |
| `ADMIN_USERNAME` | `admin` | 要更换后台登录名时填写。 |
| `ADMIN_SECURITY_PATH` | `admin` | 需要自定义后台入口时填写，格式见[后台安全入口](#后台安全入口)。 |
| `ADMIN_ALLOWED_HOSTS` | 空 | 留空不限制后台请求的主机名。限制时填 `admin.example.org,admin.example.net`，不带协议和路径。其他主机名返回 404。此项检查请求的 Host，不能限制访客 IP。 |
| `GUGU_SITE_PUBLIC_URL` | 空 | 通过反代访问或需要从 IM 打开网页表单时，填用户实际访问的地址，如 `https://gugu.example.org`，可带非默认端口，不带路径。配置文件中的 `public_app_url` 优先。 |
| `SECRET_KEY` | 空 | 建议留空。首次启动自动生成并保存到 `/config/.secret-key`，重建时复用。若自行指定，迁移和恢复时保持原值。 |
| `IM__RUNTIME_OWNER` | `disabled` | 需要本实例接收 IM 消息时设为 `node`，并配置对应平台。同一机器人只在一个实例启用消费。 |
| `AGENT__SHELL_ENABLED` | `true` | 设为 `false` 可关闭 Shell。开启后仍需沙盒就绪和相应授权。 |
| `AGENT__SHELL_SYSTEM_ENABLED` | `false` | 系统范围 Shell，常规部署保持关闭。 |
| `SANDBOX__NETWORK_PROFILE` | `none` | 沙盒默认断网。联网依赖宿主能力，见[沙盒部署说明](../../apps/web-host/deploy/bubblewrap/README.md)。 |
| `CREDENTIALS_MASTER_KEY` | 空 | 使用 BYOK 时提供主密钥材料。派生前会去掉首尾空白。 |
| `CREDENTIALS_MASTER_KEY_FILE` | 空 | 主密钥文件路径。文件内容同样按去掉首尾空白后的文本派生。 |

**主密钥材料在派生前统一去掉首尾空白**，对于 ASCII 口令材料，环境变量和密钥文件两种方式给出同一口令时会派生出同一把密钥。如果环境变量里的值本来就带首尾空白，升级到会做去空白处理的版本后，这把环境变量主密钥派生结果会改变，升级后的服务会在加载配置阶段解密失败而无法进入管理后台。**请在升级前**基于旧版本和完整备份先处理（在旧版本导出/确认配置并切换为不带空白的值后重新录入），再执行升级。

轮换主密钥或升级会改变密钥解析方式时，请先停止新任务，在旧版本完成或取消待确认操作。重新录入模型凭据不会更新数据库中已封存的确认请求。若升级后旧确认无法继续，先核对执行记录，再重新发起并确认操作。

**修改后保留原挂载并重建容器**，单纯重启不会重新读取宿主机的环境变量文件。不要将含密码的文件提交到仓库。镜像内的监听地址、存储、日志和密钥路径通常保持默认。对外换端口时修改宿主机映射，容器端仍用 `9595`。

### Compose 启动参数

使用仓库配置 `compose.yaml`和安装脚本时，在运行脚本的终端用 `export` 设置下列参数。飞牛直接从镜像创建容器时，在界面选择镜像、端口和挂载即可。

| 参数 | 默认值 | 作用 |
| --- | --- | --- |
| `GUGU_IMAGE` | `gugu-web:local` | 不指定时安装脚本从源码构建，指定时使用对应镜像。 |
| `GUGU_ENV_FILE` | `.env` | 传给容器的变量文件路径。 |
| `GUGU_PORT` | `9595` | 映射到宿主机回环地址的端口。 |
| `GUGU_DATA_VOLUME` / `GUGU_CONFIG_VOLUME` | `gugu-data` / `gugu-config` | 分别挂载到 `/data` 和 `/config`。换卷名会切换数据来源，不会自动迁移数据。 |

## 在飞牛 fnOS 中从镜像创建容器

1. 映射 TCP 9595，填写 `ADMIN_USERNAME`、`ADMIN_PASSWORD`。无需提供数据库和 Redis 连接参数。若限制管理入口，填写 `ADMIN_ALLOWED_HOSTS`。
2. 为 `/data` 和 `/config` 分别绑定专用可写目录。程序会调整目录权限。用户文件在 `/data/users`，数据库在 `/data/postgres`，Redis 在 `/data/redis`，模型密钥在 `/data/byok`，日志在 `/data/logs`。两个挂载一起备份和恢复。
3. 首次启动时自动生成未提供的服务密钥和内置数据库口令，保存在 `/config` 下。显式提供的口令和密钥须在重建时沿用。默认命令初始化 PostgreSQL 19、启动仅监听本机的数据库和 Redis、执行迁移后启动应用。访问 `/health/ready` 验证。

管理员密码留空时无法登录。默认关闭 IM 消费，同一账号只在一个实例设置 `IM__RUNTIME_OWNER=node`。管理端配置文件位于 `/config/config.override.json`。日志和受限诊断记录均在数据卷内，限制两个卷的访问权限。

## 旧部署迁移

原来使用外部数据库和 Redis 的实例，先停写并备份原库、缓存、配置、密钥及文件。核对旧挂载中的日志、BYOK 主密钥和提示词覆盖目录。在隔离副本上完成数据恢复并验证后，再切换流量。镜像检测到外部连接地址或旧版禁用内置服务的开关会停止启动。只删除环境变量不会迁移数据。

升级前检查 `/data/postgres/PG_VERSION`。17、18 等旧版本需要先用原版本导出，在独立的 19 实例中恢复验证。旧版 Python 表结构和压平前的迁移台账须另行核对，禁止强制写入新的基线。原 Compose 使用 18 的部署应在升级前固定原数据库镜像，完成迁移再切换到 19。

## 网络和验收

发布验证会在服务就绪后运行迁移检查。应用会在 `public` 业务表上安装同步触发器，正常状态仍应返回 `applied`。若提示结构不兼容，检查目标库、schema、镜像版本和[同步触发器](../../packages/database/README.md)是否齐全、启用且定义一致。不要删除迁移账本或手动改写结构指纹。

只向用户开放应用入口。TLS 终止和来源限制由反向代理或入口服务负责，转发原始 Host，支持 HTTP 流和 WebSocket 升级。SSE 路径关闭响应缓冲，使用足够长的空闲超时。数据库和 Redis 仅监听容器回环地址。

- `GET /health` 检查进程，`GET /health/ready` 检查运行就绪。数据库不可用时管理配置入口可能仍可访问，不能据此判断业务已就绪。
- 检查 `/projects`、`/admin/login` 和 `/api/v1/auth/capabilities`。用合成测试账号验证登录、项目、历史聊天附件、文件读写和 SSE 更新。重建 Web 容器后再次验证。
- IM 先用单个测试账号检查一条消息只产生一次处理，再检查进程重启、重复入站去重与附件。若归属锁冲突，检查既有运行实例，不能绕过锁。
- 常规排查从 `docker ps` 与 `docker logs --tail=100 <容器名>` 开始。受限诊断日志只供有权限的维护者使用。

## 升级、备份与恢复

首次安装脚本会拒绝已有容器或命名卷。升级时沿用原部署方式、卷名、端口与沙盒策略，不要重新运行首次安装脚本。

管理后台的「版本更新」通过 `GET /api/v1/admin/update/status` 读取部署方式。部署管理员保留两个挂载并用新镜像重建容器。后台没有启动更新或回滚的写入接口。

1. 记录当前镜像摘要、容器名、外部卷和数据目录。备份运行环境文件、配置、数据库、Redis、用户文件、提示词覆盖和全部密钥，检查备份能在隔离环境恢复。
2. 先在副本上验证版本、迁移账本与附件。对不受当前迁移契约支持的数据库，保留原系统和完整备份，另建目标库验证导入，禁止在业务库强行初始化。
3. 预构建或拉取新应用，停止原写入进程及 IM 消费，再做最终一致性备份。每个数据库或 Redis 数据卷同时只能由一个服务实例使用。
4. 等待自动迁移并检查就绪状态。完成主站、管理后台、附件、凭据、定时任务和 IM 验收后再恢复流量。
5. 出现问题时先停新写入。若存储结构已改变，先恢复同一时间点的库、用户目录、Redis、配置和密钥，再用之前的镜像启动，重复就绪和数据验收。不要用删除卷的命令做升级或排障。

## 后台安全入口

Web Host 使用 `@gugu/auth` 校验管理入口。默认 `ADMIN_SECURITY_PATH=admin`，留空等效，允许原有登录页和 API。自定义时，用 `openssl rand -hex 24` 生成随机串，在 WebHost 环境变量中只填随机串，不加斜杠（16–128 位字母、数字、短横线或下划线），重新创建容器。不要将实际路径写进客户端配置、日志或工单。

通过后台允许的域名访问根目录下的自定义路径，15 分钟内完成密码登录。登录后可刷新页面，退出、超时或轮换入口后需重新打开入口。直接访问受保护的页面和管理 API 返回 404。管理脚本须先请求入口并保留 Cookie 再登录。临时凭证仅在签发的进程中有效，多副本需保持会话亲和。保留 HTTPS 和 `ADMIN_ALLOWED_HOSTS` 限制，反代需转发自定义路径和 Cookie，避免记录入口或缓存后台页面。遗失入口时从部署环境重新配置。
