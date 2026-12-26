# 桌面客户端更新

## 临时策略备忘（待签名后恢复）

构建时通过 `GUGU_RELEASE_API_ORIGIN` 指定官方 SaaS 的 HTTPS 根地址。配置后即使安装包没有 `app-update.yml`，也能检查版本。主进程经桌面网络策略匿名查询，用户点击下载才在外部浏览器打开与平台、版本和文件名一致的 HTTPS 安装包。签名恢复前不在应用内执行安装。发布说明以纯文本显示。

开发环境显式启用的本地测试源优先。更新源地址允许本机回环 HTTP（`127.0.0.1`、`localhost`、`::1`），与默认服务器地址的回环规则一致，便于开发机查询本机 Web Host 的版本接口；其余来源仍要求 HTTPS。未配置 SaaS 更新源时，安装版可继续使用已打包的 Electron 清单。两者仍使用主进程固定的 `desktopDownloadPage`，留空只提示尚未开放。没有可用源时禁用检查。

macOS 需要正式签名和公证，Windows 的更新构建强制签名并要求发布者，不能依赖用户跳过安全提示。各平台签名和更新源就绪后，先将版本发现与签名安装后端对接，再移除手动下载限制，验证检查、差分下载、签名校验、取消安装和确认重启。两端都恢复后删除临时官网逻辑和对应测试，更新本节。

## 职责

- `index.ts` 管理检查、下载、进度、失败与安装状态，防止重复操作。
- `electron.ts` 适配 electron-updater、系统代理和下载进度。下载完成后，由主进程弹窗确认安装。
- 桌面主进程使用同一条退出流程关闭网关、提醒和本地宿主，再交给安装器重启。用户可以推迟安装以等待正在执行的任务完成。
- Renderer 通过桌面 preload 的 `guguDesktopUpdate` 读取状态、订阅状态变化和发起操作。它无法提供更新源、下载路径或跳过安装确认。

## Electron 签名渠道分发

GHCR 是更新制品的发布源，HTTPS 静态目录是客户端读取的更新源。每个系统和架构单独使用一个稳定渠道，macOS 仅发布到 `stable-darwin-arm64`。GHCR 的 OCI 标签由发布脚本更新，HTTPS 镜像由同步脚本更新。客户端使用 Electron Builder 生成的清单和平台签名校验。

1. 在对应平台设置 `GUGU_DESKTOP_UPDATE_URL` 为 HTTPS 静态站点的更新根地址。macOS 设置 `GUGU_DESKTOP_MAC_SIGN_IDENTITY`，并配置 Apple 公证凭据。Windows 设置 `GUGU_DESKTOP_WIN_PUBLISHER`，并配置签名证书。签名及公证凭据按发布环境的安全配置注入。
2. 从仓库根目录执行 `pnpm --filter ./apps/desktop build --mac --arm64`，或使用 `--win --x64`。启用更新源时，产物写到 `apps/desktop/release/<平台>-<架构>`。构建包含应用内 `app-update.yml` 及发布端的 `latest-mac.yml` 或 `latest.yml`。
3. 使用 ORAS 安全登录 GHCR 后发布。现有安装包和同版本的更新制品应保持不可变。
4. 在静态服务的部署环境运行同步。服务需要支持 HEAD 和 HTTP Range。清单文件应配置短缓存或重新验证，版本化文件可以配置长缓存。把同步设为发布流程的部署步骤，同一目标目录的同步任务应串行执行。

```sh
node apps/desktop/scripts/update/update-feed.ts publish ghcr.io/<组织>/<包> darwin-arm64 apps/desktop/release/darwin-arm64
node apps/desktop/scripts/update/update-feed.ts sync ghcr.io/<组织>/<包> darwin-arm64 <静态站点更新根目录>
```

发布先上传版本制品，之后更新 GHCR 稳定标签。同步先完整下载并校验 SHA-512，再复制版本化文件，最后原子替换客户端清单。旧的安装制品会保留，供差分下载和排查。私有 GHCR 包只需在同步服务器上配置读取凭据。

## 验收

- 用签名的已安装旧版检查更新，验证下载、进度、暂缓安装、重新打开设置后继续安装及重启版本。
- 分别用完整安装包覆盖已安装旧版，以及从同一旧版通过应用内更新升级。两条路径均在新版启动时检查原 SQLite，待执行的迁移先创建备份再应用。验证设备 ID、原有数据、窗口状态和本地文件仍可读，并检查迁移成功后清理临时快照，失败后回滚并保留一份。
- 验证断网、制品校验失败和不支持更新的开发包。客户端禁止自动降级，停止分发后使用更高版本修复；应用回退前检查数据兼容性。
