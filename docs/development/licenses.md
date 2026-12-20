# 许可证清单与检查

仓库按 Apache-2.0 发布。前端和 Web Host 按各自 pnpm 生产依赖图生成清单，共用根锁文件。变更工作区的依赖或手工资源声明后，在仓库根目录执行以下命令。

## 生成清单

```sh
corepack pnpm install --filter '{./apps/ui}...' --filter '{./apps/web-host}...' --frozen-lockfile
corepack pnpm --filter ./apps/ui run licenses:generate
```

[生成脚本](../../scripts/licenses/generate-licenses.ts) 读取各包和工作区依赖的清单，按安装版本汇总许可信息。

| 产物 | 内容 |
| --- | --- |
| `licenses/frontend.json`、`licenses/web-host.json` | 浏览器工作台与服务端的生产依赖、版本、许可证和来源 |
| `licenses/manifest.json` | 生成清单的索引 |
| `licenses/THIRD-PARTY-NOTICES.md` | 随发行物提供的第三方声明 |
| `apps/ui/public/licenses.json` | 前端许可页面读取的静态数据 |

仅更新 UI 依赖时可带 `--frontend-only` 保留现有 Web Host 清单。发版前完整生成并检查两端，核对应用镜像中额外系统依赖的发行说明。

## 合规检查

```bash
corepack pnpm --filter ./apps/ui run licenses:check
```

策略位于 `licenses/policy.json`：

- `blockedPatterns`：直接阻断检查的许可证模式。SPDX `OR` 表达式只要有一个可接受选项即可通过；`AND` 表达式要求每个选项都可接受。
- `reviewLicenses`：需要人工确认的许可证或未知许可证。
- `exceptions`：经过记录和批准的具体依赖例外，不得用于掩盖未调查的条目。

当前检查不会自动修改依赖，也不会替代发布前的许可证审查。遇到 `Unknown` 或 GPL 系列许可证时，应先确认依赖是否进入生产运行时，再决定替换、隔离或记录例外。

## NOTICE 的关系

根目录 `NOTICE` 保留项目许可证和手工补充的内嵌资源声明；具体依赖版本清单以生成的 `THIRD-PARTY-NOTICES.md` 为准。修改依赖后重新生成清单，禁止手动编辑生成文件。
