# Shell 工作区和路径边界

## 部署选择

一体化镜像在 Web 容器内启用 Bubblewrap，默认断网，不挂载 Docker 套接字。原生 Linux 由管理员一次安装独立 Debian 根和 PTY 启动器。两种部署均不将宿主机的工具目录、家目录或服务配置映射给普通沙盒。按 [Bubblewrap 部署说明](../../apps/web-host/deploy/bubblewrap/README.md) 检查主机策略和资源限制，单独验证沙盒就绪状态。

Web Shell、一次性命令、交互终端、IM Harness 和 MCP stdio 使用[共享沙盒实现](../../packages/sandbox/README.md)。缺少隔离条件时保持功能不可用并检查原因，不能回退到宿主 Shell。管理员可为 Shell 和 PTY 开启受控代理，MCP stdio 始终断网。

## 路径映射

| 运行位置 | 可见路径 | 授权来源 |
| --- | --- | --- |
| Web 个人文件 | `/personal` | 当前账号的个人文件根 |
| Web 项目工作区 | `/project` 下的授权视图 | 当前项目、工作区绑定和文件权限 |
| Web 文件技能 | `/skills/user/`、`/skills/clawhub/` | 当前账号的只读技能目录 |
| Web MCP stdio | `/workspace/default` | 仅当前账号的默认工作区，测试连接和正式调用使用相同限制 |
| 桌面 | 当前账号的本机目录和已授权工作区 | 桌面宿主负责系统路径、工作目录和平台授权 |

工作目录决定命令起点。切换目录、传入绝对路径、工具参数或模型输出都不能自行扩大访问权限。具体目录、附件、记忆和技能的分隔见[存储说明](../backend/storage.md)。

## 验收

1. 用两个隔离的合成账号创建同名文件。核对个人文件及项目的读写定位，确认另一个账号的文件不可见。
2. 检查技能读取与写入拒绝、工作区切换及撤权、符号链接和越界路径。验证普通授权下不会显示服务器物理根目录。
3. 核对默认网络策略、进程与资源上限、超时取消和退出清理。测试隔离条件缺失时的显式错误。
4. 只记录安全错误分类和不可逆指纹。避免在常规日志、可见错误和反馈截图中泄漏账号目录、文件名、命令正文或凭据。

此前独立 Docker 沙箱的[历史记录](https://github.com/Coffeiz/gugu-workspace/blob/068c5424956cd110ec71b5bbc524df04ea4aad65/docs/ops/sandbox-path-privacy.md)仅供版本追溯。
