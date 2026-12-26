# 发版与 PR 规范

发版前从两版 README 分别打开对应语言的概览、快速部署和升级手册。检查相对链接、图片与章节锚点，并在干净的发布目录验证安装命令，避免依赖未入库的脚本或配置。用实际发布标签核对镜像架构和安装包名称。

本文规定主线 PR 与 Web Host 发版流程。部署方式见[部署手册](deploy.md)，桌面安装包的构建与验收见[桌面文档](../../apps/desktop/README.md)。

## 1. PR 规范（dev → main）

- 任何进入 main 的代码必须走 dev → main 的 PR，禁止直接 push main。
- PR 标题与描述按 §1.1 编写；仓库的 `.github/PULL_REQUEST_TEMPLATE.md` 是创建 PR 时的填写模板。
- **GitHub CI 不随 PR 自动运行**。经用户授权，在 PR 分支运行 `gh workflow run runtime-integration.yml --ref <PR分支> -f mode=full -f base=origin/<目标分支>`，遵循 local skill 的代理配置。
  日常分支默认 `quick`，合并前显式选择 `full`。main 自动执行 `full`。每个桌面平台只排一次队。`quick` 仅做回归，`full` 在回归后构建目录制品并冒烟。版本标签使用 `package`，在同一平台任务中构建、验证和归档安装包。涉及更新器、安装脚本或原生依赖时可提前手动验证 `package`，无需再跑同一提交的 `full`。
- 核对 PR 最新提交的 Gugu CI 完整验收成功，包含 Docker 构建、启动和 Trivy 扫描。package 包含全部检查，quick 仅用于开发反馈。见[运行与性能说明](ci.md)。
- PR 合并前的手动 CI 与 main 合并后的自动 CI 是两个不同门禁：前者决定是否合并，后者是发版前置条件（见 §2）。

### 1.1 PR 标题与描述

每个 PR 都必须按 `.github/PULL_REQUEST_TEMPLATE.md` **完整填写**，不得只写摘要或省略章节。模板章节和检查项是 PR 描述的最低结构要求，不是可选示例。

正文的 PR 类型必须勾选本 PR **实际包含的全部类型**，允许多选；不能只选标题类型，也不能把混合改动都归到一个类型。标题仍使用“`主要类型：简短说明`”格式，只写一个最能代表 PR 主要目的的类型，并且该类型必须也在正文勾选。混合改动的各类范围在“主要变更”中分别说明。

类型如下：

- **功能**：新增用户能力。
- **修复**：修复错误或异常行为。
- **改进**：优化现有功能、性能或体验。
- **重构**：调整实现或架构，原则上不改变用户可见行为。
- **安全**：修复或强化安全边界。
- **文档**：仅文档变更。
- **测试**：仅测试或测试基础设施变更。
- **构建/CI**：构建、依赖、流水线或开发工具变更。
- **发布**：版本号、CHANGELOG 或发版流程变更。

标题应描述用户能理解的目的，不写实现流水账、内部代号或未经核实的效果。例如“`修复：复制失败时不再显示成功`”。

正文必须保留并填写以下章节，不得留空：

- **PR 类型**：勾选本 PR 实际包含的全部类型，可以多选；标题使用其中一个主要类型作为前缀。
- **变更目的**：说明现状、要解决的问题或用户需求及预期结果；有 issue、PRD 或设计文档时附链接。
- **主要变更**：列出用户可感知变化和重要实现范围；混合改动区分各部分，并明确写出 PR 不包含的相关范围。
- **验证**：列出实际执行的命令或操作及结果。未执行的测试、类型检查、构建或手动验证须逐项写明“未执行”和原因；不得把计划执行写成已通过。
- **风险与兼容性**：说明影响对象以及 API、数据、配置、权限、部署和回滚影响；无已知影响时明确写“未发现”，不能留空或只写“低风险”。
- **部署说明**：说明环境变量、镜像调整、数据库迁移、人工步骤和回滚方式；无需额外步骤时明确写“无”。
- **截图或录屏**：作为可选补充材料，UI 改动可按评审需要附上；不要求提交，也不作为 PR 完整性或合并条件。没有附材料时无需说明原因。
- **合并前检查**：逐项核对目标分支、标题/类型、验证、风险/部署和密钥/运行配置，并如实勾选；未满足项保持未勾选并说明原因。

破坏性变化不作为 PR 类型单独勾选，必须在“风险与兼容性”中明确标注受影响对象、迁移方式和回滚限制。安全修复也应在该项说明安全边界或风险变化，避免只写“安全已修复”。

不适用的必填章节仍须保留，并填写“无”或“不适用”及简短原因；“截图或录屏”是可选章节，非 UI PR 可以删除。不得保留模板提示文字、空列表、空白章节或未经核对的勾选状态。类型清单中的每一项都必须判断是否适用：适用的全部勾选，不适用的不勾选。

PR 模板是必须完整填写的描述结构，不替代 §1 的合并门槛、§2 的发布前预检或对应领域的测试要求。PR 作者应将模板提示替换为具体事实，并为不适用项说明原因。

## 2. 发版前 CI 门禁与补充验证

合并后，核对 main 合并提交的完整 SHA。该提交的 [Gugu CI](../../.github/workflows/runtime-integration.yml) 完整验收必须成功。检查被跳过的任务是否符合事件条件。未经用户授权，不得主动触发 CI、重跑或补跑。

- Gugu CI 覆盖共享 Core、数据库、Web Host、桌面宿主、前端、端到端路径及 LoopScope。数据库和 Redis 使用临时实例，模型用测试服务。
- ci-docker.yml 验证一体化部署，构建根 Dockerfile，使用临时卷检查迁移、就绪状态和页面，并在本地候选镜像上运行 Trivy。main 上的工作流只验证，不上传发布镜像。
- 仅对工作流没有覆盖且与本次变动直接相关的风险做定向验证。例如在脱敏副本上验证迁移与恢复，或核对生产卷的权限。不要重复运行整套 CI。未通过门禁时先修复，再核对新的提交。

## 3. 版本号与 CHANGELOG

Desktop、Web Host 和 UI 使用 Changesets 的 `fixed` 组统一升版，发布后根 `package.json` 镜像产品版本，供构建和横幅读取。只选直接受影响的包，内部包、LoopScope 和 SaaS 独立维护。两条 CI 工作流校验版本和变更记录，桌面打包前检查清单一致性。

- `releaseTarget` 随升版命令写入根清单。选 `both` 时按同一提交分别准备桌面包和 Web 镜像。选 `web-host` 时只发镜像。选 `desktop` 时 Docker CI 仍验证构建，但跳过上传和镜像发布。桌面安装包由 tag 工作流复用完整 CI 中通过制品冒烟的 Windows 与 macOS 构建，自动附加到同一个 Release。单端可以跳过不涉及自己的版本，已安装版本不变。
- 共用一份根 CHANGELOG。共享功能无需平台标记。专属改动在中英文对应条目前加 `[Desktop]`、`[Web Host]`、`[Windows]` 等标记。
- `apps/ui/scripts/ui-release.ts` 向共享控制台横幅注入版本、Runtime、构建日期与提交标识，并在当前输出目录生成 `version.json`。Web Host 的 Web 与 Admin 共用 `dist/version.json`，独立 Admin 和 Desktop 分别写入 `dist-admin`、`dist-desktop`。
- 发布前核对控制台 GUGU 横幅和对应的 `/version.json`。桌面开发预览和 `/design` 应显示统一版本和 Desktop，Web 与 Admin 显示同版本和 Web Host。交叉构建两个目标后检查 Web 版本文件没有被覆盖。无 Git 的构建环境保留原有时间戳标识，发布提交另核对镜像 revision。
- 随 PR 提交 Changeset，只写用户可感知的变化；排查细节进 `docs/devlog/`（按日期一篇）。
- 变更片段随各自的功能 PR 进入 dev。

### 3.1 日常双语记录与发布归档

每个需要发布的 PR 用 `pnpm exec changeset` 选择包和升版幅度，编辑生成的 `.changeset/*.md` 后一起提交。也可直接新建唯一文件名的 Markdown。兼容修复选 `patch`，兼容新增选 `minor`，不兼容变更选 `major`。同一发布单元取最高级别。纯维护改动可在 PR 说明免写原因。

```md
---
"@gugu/desktop": patch
---

- Fixes | Restore the selected language after login. | 登录后恢复已选语言。
```

每条独占一行，按 `- 英文分类 | 英文说明 | 中文说明` 填写，正文避免使用竖线。分类可选 New Features、Improvements、Fixes、Contributors、Feedback & Issue Reporters。归档时按此顺序分组，省略空分类，英文在前，中文在后。用 `pnpm release:check` 校验。语义和署名需人工核对。

使用仓库的 `pnpm release:version` 预览，确认后追加 `--write`。直接执行 `changeset version` 会绕过根日志和仓库校验。私有应用不执行 `changeset publish`。

以目标分支各应用的 `package.json` 与 Changesets 固定组为准。统一命名后的包名为 `@gugu/desktop`、`@gugu/web-host`、`@gugu/ui`。共享界面改动可选 `@gugu/ui`。专属平台标记放在两种语言的句首。归档使用北京时间，标题为 `## [版本] - YYYY-MM-DD`。1.x 维护分支的发布记录保留原格式，不计入 2.0 最新版本。

```sh
pnpm release:check
pnpm release:version both
pnpm release:version both --write
pnpm release:check
pnpm --silent release:notes
```

当前 `.changeset/pre.json` 处于 beta 模式。预发布只汇总新条目，写入后移至 `.changeset/pre/`。切换 rc 时将预发布配置的 tag 改为 `rc` 并确认预览。准备正式版时执行 `pnpm exec changeset pre exit`，再预览并写入，正式版会汇总本轮预发布条目。后续开启新周期用 `pnpm exec changeset pre enter beta`。配置变更与归档一同评审。

经授权可在 Actions 选择 `Prepare version PR`，从 `dev` 手动触发并选择范围。工作流执行版本测试和归档，创建指向 `dev` 的草稿 PR。需允许 Actions 创建 PR。复核正文并补全 PR 模板后按原有 CI 门槛验收。工作流不会合并、打标签或部署。 进入 main 仍走 dev → main。

填写规则：

- `Contributors` / `贡献者` 写实际贡献代码、测试、文档或设计的 GitHub 用户；优先引用合并 PR，必要时补充直接贡献者。
- `Feedback & Issue Reporters` / `反馈与问题报告` 写本版本正文中引用的 issue 提交者；必须同时链接 issue 编号和报告者账号。
- issue 提交者与代码贡献者是同一人时，两节仍按事实分别记录，不用把 issue 贡献混写成 PR 贡献。
- 只感谢确实进入该版本的贡献；未合并 PR、重复 issue、机器人账号和自动生成内容不列入人工致谢，除非发布负责人明确说明其贡献。
- 修复条目引用 issue 时，使用 `(#N)`；对应的致谢条目再提供完整 issue 链接和报告者账号。
- 不在发布说明中写邮箱、内部用户名、私有链接、访问令牌或未公开的用户信息。
- 如果版本没有外部贡献或 issue 反馈，省略对应章节；不要为了填充而猜测贡献者。

发版前必须从 GitHub PR/issue 元数据核对登录名和编号，不能根据 commit message、昵称或聊天记录猜测归属。

## 4. 打 tag 与发布

- **前置条件**：版本 PR 已合并进 main；合并前要求的手动 PR CI 全绿；并且 **同一个待打 tag 的 main 合并 SHA** 已通过 §2 的 Gugu CI 完整验收及其调用的 Docker 双架构构建、冒烟和扫描。不得仅凭本地测试、其他环境的测试或旧 run 打 tag。
- 附注标签必须是根包版本加小写 `v`，例如 `v2.0.0-beta.1`、`v2.0.0-rc.1` 或 `v2.0.0`。beta、rc 序号由 Changesets 生成，新周期可从 0 开始。Docker 工作流校验标签与根版本一致，预发布不更新 latest。
  备份/基线等非版本用途的 tag 用 `backup/…`、`baseline-…` 命名，不会触发发布流水线。
- tag 打在 **main 的合并提交**上，附注 tag。**发布命名口径**：
  - **tag 附注**：单行简式 `vx.y.z：一句话摘要`（v1.1.1 样式），不写完整更新内容；
  - **GitHub Release** 使用完整标签作标题。Product release 创建 Release 时使用该提交中对应版本的双语归档正文。已有 Release 不覆盖，失败时修正后使用新版本。仅发布桌面端也使用相同工作流和归档正文。

推送 tag 前核对本地提交与已验收的 SHA。远端操作遵循 [AGENTS.md](../../AGENTS.md) 的授权和历史保护约定。

### 发布与验收

仅发桌面时核对 Docker 验证通过且发布任务已跳过，按标签创建双语 Release 并核对桌面安装包。以下镜像步骤仅适用于 both 和 web-host。

1. 监控对应 tag 的 Product release，检查构建、迁移与页面冒烟、扫描、发布和签名各步骤。两种架构使用独立原生运行器，各自导入归档、检查架构并运行冒烟和 Trivy 扫描。通过后将 `verified-web-amd64`、`verified-web-arm64` 传递到发布任务，不在发布阶段重新构建。
2. 检查 `ghcr.io/coffeiz/gugu-web` 和 `docker.io/coffeiz/gugu-web` 的版本标签指向相同摘要，镜像按摘要使用 Cosign 签名。稳定版还更新 `latest`。核对 CI 摘要和发布说明。
3. Web Host 镜像只发布到 GHCR 和 Docker Hub。GitHub Release 保留说明，R2 只记录 Web Host 镜像元数据。离线部署先按摘要验证镜像签名、拉取目标架构并用 docker save 导出，制作差分时保留首次导出的原始文件。
4. 两个镜像仓库的稳定版标签保留最新 10 个，预发布和其他别名不参与计数。清理失败时检查仓库授权和告警，保留当前线上版本及其回滚依据。

### 发布失败处理

先核对失败提交、镜像摘要、已上传的标签和签名。不得覆盖 Git 历史或将未经验证的镜像推进生产。需要修复代码时走新的 PR 和版本号。只有全部必需任务通过且发布物齐全后才能宣布发布完成。

## 5. 生产部署

按[部署手册](deploy.md)选择与已有数据目录、卷和外部服务匹配的配置。上线前保存当前摘要、环境配置、数据库备份、用户文件和主密钥，验证恢复可行。切换前暂停写流量、IM 和后台任务。一体化镜像启动时自动迁移，先在隔离副本上验证升级和恢复，切换后检查迁移状态。

逐项检查 `/health`、`/health/ready`、主站与 Admin 静态资源、登录、流式会话和附件读取。反向代理须保留 Host，关闭事件流缓冲，对入口 HTML 重新验证缓存。只在指定实例开启 IM。出现异常先停止新版本写入，再依据迁移兼容性恢复镜像或整套备份，保留旧镜像和卷直到验收结束。


## 6. Tag 自动构建与发布

推送与产品版本一致的 vX.Y.Z、vX.Y.Z-beta.N 或 vX.Y.Z-rc.N 附注标签后，Product release 校验 main 历史、产品版本、releaseTarget 和双语归档，然后调用 Gugu CI 的 package 模式。校验、跨平台测试、安装包冒烟、Docker 迁移与页面冒烟、镜像扫描全部通过后才可发布。工作流不自动升号、创建标签或部署。CI 失败会阻止对应 Release，不能用旧提交的成功记录代替。

releaseTarget=both 发布 WebHost 镜像和桌面安装包，web-host 只发布镜像，desktop 只发布安装包。完整 CI 仍验证全部宿主。已验证镜像使用 `verified-web-<架构>` 传递，不在发布阶段重建；桌面使用同一次 CI 的 desktop-electron 平台归档，只提取顶层 exe、dmg、zip 和 blockmap，排除解包目录、调试文件和重复归档。

WebHost 以摘要推送两个子镜像，再为同一版本创建包含 linux/amd64 和 linux/arm64 的镜像索引。核对 GHCR 与 Docker Hub 索引摘要和平台列表，分别签署两个仓库的多架构索引。稳定版仅在 Release 成功后将 latest 指向该索引，预发布不更新 latest。桌面签名能力仍依赖现有打包配置；当前 CI 禁用证书自动发现，自动发布并不表示安装包获得 Apple 公证或 Windows 代码签名。正式发行前按桌面文档核对签名要求。

最终 Release 等待全部目标完成，使用已归档双语正文和完整 tag 作标题。预发布标记 prerelease 且不设 latest。不同 tag 独立执行，同一 tag 串行，不覆盖已有 Release 或制品；不要通过移动标签重发。Docker 发布需要现有 Docker Hub 凭据及 packages/id-token 权限，只有发布任务获写权限。按摘要从任一仓库拉取镜像，外部数据库与运行配置另行准备。

### R2 发布产物镜像

在 GitHub 仓库的 **Settings → Secrets and variables → Actions** 配置：

| 类型 | 名称 | 值 |
| --- | --- | --- |
| Secret | `R2_ACCESS_KEY_ID` | 发布桶的 R2 Access Key ID |
| Secret | `R2_SECRET_ACCESS_KEY` | 发布桶的 R2 Secret Access Key |
| Variable | `R2_BUCKET` | 发布桶名称 |
| Variable | `R2_ENDPOINT` | Cloudflare 控制台提供的 R2 S3 API endpoint |

在 Cloudflare 将凭据的 **Object Read & Write** 权限限定到发布桶。两个 Variable 都为空时跳过 R2 同步，填写任意一个后须配置完整。

正式发布工作流在 GitHub Release 完成后将同标签的附件同步到 `releases/<tag>/`。仅桌面安装包和 blockmap 作为附件上传，Web Host 在清单中记录镜像仓库、平台与索引摘要。同步失败时，在 Actions 中重跑失败的任务即可复用已有 Release。SaaS 使用该目录发现桌面端和 WebHost 的新版本。

附件全部上传后，工作流最后写入同目录的 `manifest.json`，包含版本、渠道、GitHub 发布时间、发布说明、文件名、字节数与 SHA-256。发布格式及信任边界见 [更新器说明](../../packages/updater/README.md)。

R2 按产品版本号降序保留最近 5 个正式版和最近 3 个预发布版（Beta 与 RC 合计）。按标签计数，单端发布也占一个名额。补发超出保留范围的旧版本会在当次同步后清理。GitHub Release 历史附件保持不变。

工作流串行重建 `channels/stable.json` 和 `channels/beta.json`，索引上传成功后才删除过期清单中列出的制品及清单本身。未完成上传、未知标签和清单外对象不自动删除。清理中断时可重跑索引任务。

### 启用版本检查

1. 在 SaaS Server 设置 `SAAS_RELEASE_PUBLIC_ORIGIN` 为发布桶公开 HTTPS 根地址。不要填写 S3 写入端点。两个渠道文件都应可读，空渠道发布空数组。更新 Server 镜像时先同步包含新版 `@gugu/updater` 的上游源码。
2. 在 GitHub Actions 的 Repository variables 设置 `GUGU_RELEASE_API_ORIGIN` 为 SaaS 的 HTTPS 根地址（不含路径）。构建时注入桌面主进程和 WebHost 镜像。现有 WebHost 可在容器环境覆盖，桌面安装包须重新构建。未设置时关闭 SaaS 查询，不影响已有的 Electron 测试通道和本地差分任务。
3. 核对 `/api/v1/releases/latest?product=desktop&channel=stable&platform=win32-x64` 和对应平台的版本、文件大小与摘要。渠道索引缓存最长五分钟。客户端只下载用户选择的完整包，WebHost 差分安装仍需独立批准。

只向发布桶上传可公开的安装包及发布信息。发布说明最多保留 32000 个字符。每个渠道按标签保留，连续单端发版可能使另一个平台在保留范围内没有候选版本。
