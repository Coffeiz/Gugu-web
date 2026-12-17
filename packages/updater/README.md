# @gugu/updater

咕咕桌面端、WebHost 和发布工具共用的内部 TypeScript 包。负责产品版本、渠道、发布清单、文件摘要、差分归档和更新状态契约。宿主决定何时下载、如何确认以及如何安装。

## 桌面签名待办

签名就绪前，桌面开发版和正式版统一使用官网手动下载。恢复应用内更新的条件和步骤见[桌面更新备忘](../../apps/desktop/src/main/updater/README.md)。Web Host 不受影响。

## 构建与测试

在仓库根目录使用 Node.js 26 和工作区锁定的 pnpm 版本。

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm --filter @gugu/updater build
corepack pnpm --filter @gugu/updater test
```

构建生成 `dist/` 和类型声明。工作区应用通过包名导入。发布脚本在仅检出源码的环境中使用显式的 TypeScript 相对路径。桌面端与 WebHost 的开发监听会重编译共享包。

## 公共入口

| 入口 | 环境 | 职责 |
| --- | --- | --- |
| `@gugu/updater` | 浏览器、Node | 版本比较、渠道选择、桌面源地址、归档清单校验及下列契约 |
| `@gugu/updater/contracts` | 浏览器、Node | 桌面命令和状态、进度取整、差分任务状态解析 |
| `@gugu/updater/node` | Node | 流式文件摘要、zstd 补丁制作、检查、临时还原 |

```ts
import { compareVersions, parseManifest, releaseChannel } from '@gugu/updater'

export function newerStableRelease(data: unknown, current: string) {
  const manifest = parseManifest(data)
  return releaseChannel(manifest.version) === 'stable'
    && compareVersions(manifest.version, current) > 0
}
```

产品版本接受 `x.y.z`、`x.y.z-beta.N`、`x.y.z-rc.N`。同版本按 beta、rc、正式版排序，序号按数值比较。beta 和 rc 进入 beta 渠道。正式版进入 stable 渠道。

## 发布与消费

配置 [R2 仓库变量和密钥](../../docs/ops/release.md) 后，发布工作流按标签复制已验证附件，最后写入版本清单。渠道索引按版本降序列出已写入清单的版本。单端发布时，读取方应选择包含目标平台的最近版本。

```text
channels/stable.json
channels/beta.json
releases/v<版本>/manifest.json
releases/v<版本>/<GitHub Release 附件名>
```

索引字段为 `schema: 1`、`channel`、`versions`（版本号不带 v）。清单字段为 `schema: 1`、`channel`、`version`、`files`。每个文件包含 `name`、字节数 `size`、小写十六进制 `sha256`。新增平台须同步更新发布收集规则、清单校验和测试。摘要用于检查文件完整性，发布者身份由平台签名或独立可信审批确认。

- [桌面端](../../apps/desktop/src/main/updater/README.md) 使用 HTTPS 静态目录和 Electron 原生 YAML、blockmap 协议，校验 SHA-512。主进程管理代理、下载、安装确认与退出。开发测试模式只下载校验。
- [WebHost 宿主工具](../../apps/web-host/scripts/update/README.md) 使用独立批准的补丁清单 SHA-256，要求 zstd 支持 `--patch-from`。基线和目标归档上限均为 1 GiB。`restore` 回调只在还原文件通过校验后运行，回调结束即清理临时目录。Docker 导入、备份和回滚由宿主工具与部署脚本负责。
- Admin 使用 `parseDeltaState` 读取已批准任务，阶段为 ready、running、done 或 failed。服务端负责管理员鉴权及任务 ID 匹配。

R2 索引目前用于发布归档。切换线上下载源需要部署对应的 Electron 渠道文件或经宿主批准的 WebHost 补丁。发布归档清单、Electron 清单和离线补丁清单各有独立用途。
