# 咕咕 · 前台设计规范

> 整理自产品讨论，最后更新：2026-09-12

## 概述

这是咕咕前台（用户侧 Web 应用）的设计规范手册，给写代码的人（含未来改代码的 AI）对照用——不是产品介绍。设计语言是**冷淡紫灰色调的轻玻璃视觉**：浅灰到冷灰蓝的渐变背景上叠加半透明表面、细边框和阴影；常驻内容面板默认不模糊背景，导航侧栏保留 blur，弹窗/菜单等临时浮层也可按需使用真实 `backdrop-filter`。全文按「产品定位 → 技术选型 → 文件架构 → UI 设计规范（色彩/字重/交互等具体规则）→ 核心页面与组件 → 功能清单 → 文案规范 → 设计文件」组织，越往后越具体到像素值和 CSS 属性，改代码时直接定位对应章节查数值即可。

---

## 一、产品定位

- **类型**：ToC 优先，未来扩展 ToB
- **核心用户**：想推进个人目标 / 做成长记录的个人用户（工作、创作、学习、生活；创作者是重点群体之一），未来扩展到团队/企业
- **一句话**：项目管理后台，统一管进度、排期、文件，支持自然语言交互

---

## 二、技术选型

| 层级 | 选型 | 说明 |
|------|------|------|
| 前端 | Vue 3 + Vite | `<script setup>` + Pinia |
| 图标库 | Phosphor Icons（`@phosphor-icons/vue`） | MIT，UI 操作图标统一 `weight="bold"` |
| 后端 | Node.js + TypeScript | Web Host 使用 Fastify；Core、Database、Gateway 在 Desktop/Web Host 间按契约复用 |
| 数据库 | PostgreSQL + Redis | 结构化数据 + 缓存/实时 |
| 文件存储 | 阿里云 OSS / 本地 | 可切换，Admin 配置 |
| 模型 | 可配置（Qwen / Anthropic / OpenAI 兼容） | Admin 后台热更新 |
| 实时通信 | SSE（Server-Sent Events） | Agent 对话流式输出 |

**ToB 扩展策略**：前端和数据库基本不动，后期加多租户逻辑和权限体系即可。

---

## 三、文件架构

### 前端（Vue 3）

```
apps/ui/
├── src/
│   ├── assets/          # 字体、图片、全局 CSS
│   ├── components/
│   │   ├── common/      # DatePicker、AppSidebar、NavItem、GuguChat（悬浮球对话）等通用组件
│   │   └── business/    # ProjectCard、CalendarCell 等业务组件
│   ├── views/
│   │   ├── Dashboard/
│   │   ├── Projects/
│   │   ├── Calendar/
│   │   ├── Files/
│   │   └── Chat/        # 自然语言对话入口（悬浮球展开）
│   ├── stores/          # Pinia 状态管理
│   ├── composables/     # useCalendar、useAgent 等可复用逻辑
│   ├── services/        # API 请求封装
│   ├── router/
│   └── utils/
```

### 后端（Node.js）

```
apps/
├── web-host/            # Fastify API、Web 运行时、后台任务与服务端适配
└── desktop/             # Desktop Host 与本地运行时适配
packages/
├── core/                # 跨宿主业务规则、Agent Loop 与应用契约
├── database/            # 共享数据库 schema、迁移和数据库基础设施
├── gateway/             # IM 网关协议与运行时
└── log/                 # 共用结构化日志和诊断契约
```

后端业务由 Node.js 实现。共享逻辑与契约进入工作区共享包，Web Host 和 Desktop 负责各自的宿主适配。模块边界和命令见 `agentskills/node-webui/SKILL.md`。

---

## 四、UI 设计规范

### 视觉风格

参考：Glassmorphism + 冷淡灰色系

- **背景**：顶部浅灰（`#e8e9ee`）→ 底部冷灰蓝（`#9aa2b8`），`160deg` 线性渐变，固定不随内容滚动
- **卡片**：半透明 tint、边框高光 + 轻阴影构成层次感；常驻卡片不使用 `backdrop-filter`，hover 时背景/阴影以 `0.25s ease` 淡入淡出，不立即亮起
- **边缘高光**：`inset 0 1px 0 rgba(255,255,255,0.95)` 顶边亮线模拟玻璃切割倒角
- **阴影**：轻阴影 `0 4px 16px rgba(80,90,110,0.08)`，扁平化，不堆叠
- **圆角**：玻璃表面（含桌面 L3）和内容卡片使用 `sm`（14px），常规控件使用 `xs`（10px），紧凑控件使用 `compact`（6px），桌面 L2 使用 `md`（20px）。

### 表格与网格

- **保留底色**。表头、隔行纹理、日期和数据颜色属于静态底层。交互样式统一由 `apps/ui/src/shared/assets/styles/components/cell-overlay.css` 提供。单元格用 `isolation: isolate` 把两个覆盖层放在底色与内容之间，保留表格边线、文字、光标和点击目标。
- **分别显示选中与悬停**。`::before` 使用 `--cell-selected-overlay`，`::after` 使用 `--cell-hover-overlay`。两层均为半透明，关闭指针命中，只对透明度应用 `--hover-motion-micro`。移出时选区保持，开启减少动态效果时立即切换。
- **接入方式**。Markdown 编辑器直接识别 `.selectedCell`。新网格给单元格加 `.cell-overlay`，用 `aria-selected` 或现有选中类表达状态。按行交互的表格用 `.cell-table-rows`，在行上标记选中，每个单元格独立绘制。大型只读工作表仅为命中格创建覆盖层。
- **日历**。月视图需要跨事件条跟踪日期，用 `.cell-hover-managed` 配合 `.cell-hovered`。周末、框选范围和周视图表头通过令牌定制颜色、内缩和圆角，范围首尾仍由日期数字强调。跨小时的连续时间段沿用独立定位的区域层。

### 可选列表卡片

- 笔记、终端、邮箱中间栏、联系人等点击后保持选中状态的列表行统一挂载 `.selectable-list-card`。共享样式负责底色、描边、悬停位移、阴影及焦点轮廓。组件负责内容布局和数据状态。
- 悬停轻抬 1px，阴影和高光随 `--list-card-motion`、`--card-overlay-motion` 双向渐变。开启减少动态效果时位移与过渡归零。
- 用交互控件的 `aria-pressed` 表达选中状态。卡片里另有独立操作时，可由容器的 `.selected` 同步呈现高亮。选中描边和覆盖层统一使用 `--list-card-selected-*`，光标离开后高亮仍保留。笔记纸色等专属底色可继续由组件提供。

**圆角形状约定**
- 面板和控件统一使用普通圆角（`corner-shape: round`），按组件规格设置半径。`.glass-card` 面板使用 `border-radius: var(--radius-md)`。
- 顶栏直接用 `.glass-card` 的静态 tint，不挂载独立 `GlassBg`；宿主保持 `overflow: visible`，避免顶栏按钮的外发阴影被裁掉
- 其他明确采用 `GlassBg` 的工具栏，仍由 `GlassBg` 自己负责圆角裁切（`overflow: hidden` 放在背景层，不放在宿主）

**Surface blur 约定（全走 CSS 变量，明确哪些 surface 需要背景采样）：**

| 档 | 变量/落点 | 值 | 用途 |
|---|---|---|---|
| 常驻面板 | `--glass-card-blur` | `none` | 页面内容卡、顶栏和 Admin 内容卡；用 tint、边框和阴影建立层次 |
| 导航与画布控件 | `--popup-blur` / `--glass-blur` | 主题 token | 应用/Admin 侧边导航；画布工具栏、抽屉及实体贴纸 |
| 临时浮层 | `--popup-surface-blur` / `--glass-blur` | 主题 token | `.popup-menu`、日期选择器、搜索下拉、弹窗卡片、聊天/媒体预览等浮在页面内容上的 surface |
| 拖拽代理 | Interaction Runtime 代理视觉 | 由 runtime 与卡片组件共同管理 | 独立的短暂交互材质，不改变常驻面板默认无 blur 的契约 |

### 页面骨架与加载态

- **统一等待 150 ms**。Web 和桌面页面使用共享的 `SkeletonGate`，路由占位复用同一个延迟常量。加载立即开始，短于门槛时直接显示结果。路由交接沿用本次导航的剩余时间，不另起一段延迟。页面复用已有 L2 外壳，快速切页取消旧占位。

- **玻璃面板优先**。切页或首载时先显示目标页的 L2 玻璃区域，包括正式页面的面板边界、底色、圆角和栏间距。面板内部再显示卡片、表格或工具栏占位。材质沿用该端的正式页面，保持主题和层级一致。
- **占位与正式内容对齐**。按目标页保留工具栏、主栏和侧栏的相对位置。项目使用看板列，日历使用日期工具栏、日历网格和详情栏，终端使用会话列表和输出区，画布使用底部工具栏和右侧抽屉。定时任务、技能、MCP 与文件库的卡片占位按正式卡片的列数、列宽、间距和响应式断点排布，文件列表视图使用行占位。
- **加载完成时原位替换**。玻璃面板、主要分栏和控件外壳在骨架与正式内容之间保持稳定。Web 和桌面端复用相同的布局契约，并沿用各自的工作区尺寸与定位。

- **独立窗口首帧可关闭**。无原生标题栏的桌面窗口（如项目编辑卡和文件预览）在 HTML 启动壳中提供真实关闭按钮，由预加载脚本接入可信的窗口关闭接口。首帧展示不依赖 Vue、数据请求或文件渲染。加载失败时只在内容区显示错误或重试，保留可用的关闭按钮。
- **独立窗口统一开窗与交接**。项目编辑卡、文件预览及后续独立窗口复用 Electron 的 `presentDesktopSecondaryWindow`、preload 的骨架绘制通知和渲染端的 `finishDesktopSecondaryBoot`。宿主收到静态骨架就绪信号即显示窗口，业务校验和数据加载并行进行。首次骨架等宿主确认窗口已显示，并经过绘制帧后再交接。交接后内容仍在加载时继续在原位显示骨架。
- **独立窗口沿用正式窗口框架**。启动骨架与正式窗口复用标题栏、内容区边界和关闭按钮样式，标题栏高度、关闭按钮位置及可点击范围在交接时保持一致。骨架仅占据等待数据的区域。已有窗口框架内的二次加载沿用共享的 150 ms 骨架延迟。

### 两种静态玻璃表面：标准 glass-card vs GlassBg 仿玻璃

前台有两种玻璃实现，视觉相似、技术路径和 hover 机制完全不同：

| | 标准 `.glass-card` | `GlassBg` 仿玻璃（faux glass） |
|---|---|---|
| 绘制 | 宿主自身绘制半透明 tint、边框和阴影；默认无 `backdrop-filter`，允许明确的局部 surface opt-in | `.glass-bg > .gb-tint` 叠层（`z-index:-1`），无 backdrop-filter |
| 适用 | 常驻内容面板与顶栏 | 明确需要 faux glass 边缘/高光结构的工具栏 |
| 现例 | 技能页、终端页、文件库主面板和顶栏 | 日历工具栏、文件工具栏；顶栏不使用 GlassBg |
| hover | global.css `.glass-card:hover`，token `--glass-card-background-hover` | component-theme-refinements.css 契约规则 `.glass-card:hover .gb-tint` 切 `--surface-glass-hover`（带 0.25s 过渡） |

笔记列表和阅读面板沿用常驻 Glass，通过底色、边框和阴影建立层次。

页面工具栏的上下、左右内边距统一用 `--toolbar-inset`（当前取 `--space-md`），高度随控件和内边距计算。紧凑的浮动工具栏可以用 `--space-sm`，四边同值。加载占位应和正式工具栏对齐。

工作区页面内容面板四边使用 `--page-content-inset`（取 `--space-md`），与工具栏内的控件对齐。多栏页面的各个面板沿用同一内边距，全宽分割线和粘性表头可以跨越内边距。卡片、列表项、分组和加载占位的内外间距使用现有 `--space-*` 令牌。 小卡片和小弹层的内容内边距统一使用 `--space-sm`（8px）。 中型卡片（项目、笔记、文件、文件夹、定时任务、技能和连接器）使用 `--space-md`（12px）。同组卡片之间使用 `--space-xs`（4px）。 同组选项之间统一使用 `--option-gap`（1px），适用于菜单项、分段切换和表单选项。常规卡片间距与选项内容内边距沿用各自的空间令牌。带全宽操作区时，正文与操作区的横向内边距对齐。

**内容间距统一使用 Space 令牌**：分区、卡片、表单字段、列表、提示文字和分隔线周围的 `margin`、`padding`、`gap`、`row-gap`、`column-gap` 使用 `--space-xs`（4px）、`--space-sm`（8px）、`--space-md`（12px）、`--space-lg`（16px）、`--space-xl`（24px）五档。已有语义令牌（如 `--page-content-inset`、`--toolbar-inset`）优先保留。不要在内容布局中新增任意像素间距；固定控件尺寸、边框宽度以及为图标/文字基线做的 1px 光学校正不属于内容间距，可以保留像素值。调整页面时检查该页面所有内容区域，避免只修被选中的单个字段后留下不一致的间距。

实现红线（多次踩坑）：
- 仿玻璃的 hover tint 规则**必须放全局样式表**（component-theme-refinements.css 的 `.glass-card:hover .gb-tint`）；写在 GlassBg.vue 或宿主的 scoped style 里（含 `:global` 写法）会被编译器丢弃 `.gb-tint` 后代部分而静默失效。
- 不想要 hover 的面板用 opt-out 契约：`--glass-card-background-hover` / `--glass-card-shadow-hover` 自映射回静止值（技能页、终端页先例）。**禁止恢复主题层「暗色一刀切 hover 屏蔽」**（transparent/同值自映射批量压制已于 2026-09-11 清理）。
- 暗色 glass hover 高亮幅度在 theme-refinements.css 暗色段标定（`--surface-glass-hover`，现为 7% 白，用户实测 9% 偏亮）；亮色直接走各主题 `--theme-glass-hover`。
- 页面主面板把底色钉成 `--column-bg`（技能页/终端页做法）时，背景与 hover 两个 token 都要钉，只钉静止不钉 hover 会出现 hover 高亮突兀。

### 色彩

| 用途 | 色值 |
|------|------|
| 主强调（紫灰） | `#7b7fb2` |
| 次强调（粉灰） | `#c4afc8` |
| 第三强调（青灰） | `#7ab8c8` |
| 正文 | `#1e2028` |
| 次要文字 | `#8a8fa8` |
| 成功 | `#5a9e88` |
| 警告 | `#b07858` |

**次要文字/图标统一走 `var(--text-secondary)`（不要硬编码 `#8a8fa8` 或另开近似色）**：顶栏日期、文件库/项目编辑卡路径面包屑的上层路径段、文件库工具栏纯图标按钮（`.nav-hist-btn`/`.select-mode-btn`/`.view-toggle button`）、顶栏「上传文件」按钮、日历工具栏「今天」按钮与「月/周」切换未选中态、日历周视图星期栏、定时任务卡片的时间行、日历活动提醒的渠道描述区（标签/chip/测试发送按钮）、通知弹窗「全部已读」按钮，均属此类。此前 `.reminder-lead`/`.reminder-add-btn`/`.reminder-test-bar`（渠道相关几处）、通知弹窗 `.notif-mark-all`、日历工具栏 `.view-toggle button` 各自硬编码了 `#65688f`/`#7b7fb2`/`#8a8fa8`，与其余次要文字不一致或没走变量，已统一改用 `var(--text-secondary)`。

注意：`.paste-btn`/`.sort-btn`/`.select-all-btn`/`.new-folder-btn` 这类**强调色小按钮**（默认态即 `var(--color-primary)`、非灰色）是另一种有意的视觉层级，不属于"次要文字"范畴，不要一并改灰。

**导航项（三态：未选中/hover/选中）另有一套专用配色，不套用「次要文字」规则**：未选中 `#767980`（比 `--text-secondary` 更深、更低饱和度）、hover `var(--text-primary)`、选中 `#6b6fa0`（比 `--color-primary` 更深一档）+ `font-weight:700` + 白色玻璃背景 `rgba(255,255,255,0.38)` + 描边 `rgba(255,255,255,0.62)` + `inset 0 1px 0 rgba(255,255,255,0.85)`。已应用于 `AppSidebar.vue` 主导航（`NavItem.vue`）、`AppSidebar.vue` 通知按钮（`.notif-btn`）、`ProfileModal.vue` 设置弹窗左侧导航（`.pm-nav-item`/`.pm-logout`）——这三处结构相同（各自手写一份 CSS，非共用组件），新增同类导航项时按此配色抄一份，不要沿用旧的 `rgba(30,32,40,0.62/0.82)` 或直接用 `var(--color-primary)` 做选中色。

### 项目品牌色的文字用法

项目品牌色（`accent`）直接用于文字会因亮度不足导致可读性差（如 `#9590c4` 在白底上对比度不够）。规范如下：

| 用途 | 处理方式 |
|------|---------|
| 胶囊 / 条块 **背景**（无进度） | `hexAlpha(accent, 0.1)` — 10% 透明度 |
| 胶囊 / 条块 **背景**（有进度） | `linear-gradient(to right, hexAlpha(accent,0.32) 0%, hexAlpha(accent,0.32) {fill}%, hexAlpha(accent,0.1) {fill}%, hexAlpha(accent,0.1) 100%)`，硬切割，填充量 = 当前阶段进度 |
| 胶囊 / 条块 **边框** | `hexAlpha(accent, 0.3)` — 30% 透明度 |
| 胶囊 / 条块内**标题文字** | `darkenHex(accent)` — RGB 各通道乘以 0.60 压暗 |
| 侧栏条目标题（带彩色左边栏的样式） | `darkenHex(accent)` — 同上 |
| 状态点 / 小标签文字 | `accent` 原色（面积小，可读性要求低） |

```js
// 共用工具函数（在每个需要的 .vue 中本地定义），默认参数 0.60
function darkenHex(hex, amount = 0.60) {
  const r = Math.round(parseInt(hex.slice(1,3),16) * amount)
  const g = Math.round(parseInt(hex.slice(3,5),16) * amount)
  const b = Math.round(parseInt(hex.slice(5,7),16) * amount)
  return `rgb(${r},${g},${b})`
}
```

已应用场景：Dashboard 近期节点胶囊、总览项目列表百分比、日历项目条/chip/弹窗、日历侧栏卡片标题与近期节点胶囊。项目名称（Dashboard 项目列表 + 看板 ProjectCard）使用 `amount=0.40` 更深版本。

**进度渐变统一实现方式**：`.cap-capsule` 背景统一由 CSS 变量 `--cap-bg` 驱动（`global.css: .cap-capsule { background: var(--cap-bg) }`），各模板通过 `:style="{ '--cap-bg': capBg(color, progress) }"` 传入；`capBg()` 在有进度时返回渐变，无进度时返回纯色，活动事件 `progress=0` 走纯色分支。日历项目条同理，通过 `barSegFill(bar)` 将进度换算为当前段在项目总时间轴中的填充比，使多行条进度连贯（跨周段不重置为 0%）。

### 项目/活动条目的字重规范

| 元素 | 字重 |
|------|------|
| 类型标签（项目、活动、截止日等） | `font-weight: 600` |
| 名称文字（`.cap-name`，项目名、活动名） | `font-weight: 700`（global.css 统一定义） |
| 辅助按钮（更多） | `font-weight: 500` |
| 弹窗日期标题 | `font-weight: 700` |
| 日历格子日期数字 | `font-weight: 500`（今日日期 700） |

弹窗日期标题不使用 `text-transform: uppercase` 或 `letter-spacing`，这两个属性对中文无效且影响视觉效果。

**活动名称颜色**：近期节点胶囊中，活动 `cap-name` 颜色与日历格活动 chip 保持一致，均使用 `darkenHex(accent)`（TYPE_COLOR/TYPE_ACCENT 对应颜色 × 0.60 压暗），不使用 `var(--text-primary)`，确保彩色系一致。

### 文件操作按钮

全局共享两个类（定义在 `global.css`），覆盖三个页面（Dashboard FilePanel、文件库、ProjectModal 右栏）：

| 类名 | 场景 | 尺寸（默认） |
|------|------|------|
| `.file-card-btn` | 卡片/文件夹 hover 浮现的悬浮按钮 | 20×20px |
| `.file-list-btn` | 列表行 hover 浮现的行内操作按钮 | 24×24px |

**`.file-card-btn` 样式**：`rgba(255,255,255,0.78)` 白底 + `blur(4px)` + 轻阴影，hover 变纯白，`.del` modifier hover 变红 `#e05555`。

**`.file-list-btn` 样式**：无背景，默认 `opacity: 0`，父行 hover 触发（各页面 scoped：`.list-row:hover .file-list-btn { opacity: 1 }`），hover 浅紫背景，`.del` modifier hover 变红背景。

**尺寸覆盖**：ProjectModal 卡片较小，通过 scoped CSS 覆盖为 17×17px、`border-radius: 4px`、`::after` inset 缩至 `-1px`。

**重命名按钮交互**：进入重命名状态后，铅笔图标（`PhPencilSimple`）切换为勾图标（`PhCheck`），再次点击执行确认提交，`title` 同步变为"确认"。按钮加 `@mousedown.prevent` 阻止 input blur 先于 click 触发导致状态重置。点击后自动全选文件名（`startRename` 内 `el.focus(); el.select()`，以及 input 上 `@focus="$event.target.select()"`）。

**卡片重命名输入框**：使用共享 ghost sizer（隐藏的 `rename-ghost` 撑开名称行，输入框覆盖其上），确保进入编辑时卡片高度不变。单输入模式沿用自然行盒尺寸：ghost 决定 sizer 高度，input 绝对定位覆盖其上；不要给共享单输入 sizer 强制 `1lh` 高度或 `appearance: none`。文件夹、文件名与后缀输入继承名称行行高；若输入内容盒不足，只扩展绝对定位 input 到名称行预留留白（当前上下各 1px），不得压低 `line-height`，也不得改变 ghost/sizer 的流式高度。分段布局只增加容器规则，禁止只给文件输入另设输入外观。文件与文件夹必须复用同一输入框基础 class、外观规则与 `--rename-input-*` / `--input-*` token；文件名分段只负责名称/后缀布局，不得重复绘制焦点描边。输入框不得覆盖元信息或撑高卡片；焦点态只使用标准高亮描边。验收时用含下伸字母的值（如 `gg`）检查文件与文件夹的字形、文字基线、输入框高度和相邻元信息间距。

### 图标

- **统一使用 Phosphor Icons**（`@phosphor-icons/vue`，MIT）：UI 操作图标统一 `weight="bold"`
- 保留手写内联 SVG 的场景：viewer 内控件、装饰性插图、带旋转动画的方向箭头
- 内联 SVG 规范：`stroke-width: 1.5`，`stroke-linecap: round`，`fill="none"`，继承 `currentColor`
- 不使用 Emoji 或彩色图标
- 旋转动画的 SVG 需加 `transform-box: fill-box; transform-origin: center` 防止旋转时改变按钮宽度

### 排版

- 字体：`PingFang SC`，fallback `Segoe UI`
- 导航文字：`14px`，选中态 `font-weight: 700`（配色见「色彩」章节「导航项（三态）」）
- 卡片标题：`16px / 700`
- 正文：`13–14px / 400`
- 辅助信息：`11–12px`，`color: var(--text-secondary)`

### 交互规范

- 导航项三态配色见「色彩」章节「导航项（三态）」一节，此处不再重复（旧版曾写 hover 文字 `rgba(30,32,40,0.82)`、active 文字 `var(--color-primary)` + `font-weight:600`，已被色彩章节的新配色取代，勿沿用）
- 底层面板 hover：`background`、`box-shadow` 以 `0.25s ease` 过渡，淡入淡出不突兀；统一定义在 `.glass-card` 的 `transition`，所有面板自动继承
- 按钮/卡片 hover：轻微 `translateY(-2px)` + 阴影增强，`transition: 0.25s cubic-bezier(0.34,1.2,0.64,1)`
- **按钮按压反馈分两类，别混用**：
  - `press-fx`：**只按下、不悬停上浮**。统一定义在 `global.css`，hover 只加阴影 `0 4px 14px rgba(80,90,110,0.3)`，active 才 `translateY(1px) + opacity 0.93`。适用场景：顶栏「上传文件 / 新建项目」、定时任务「新建任务」、聊天里的文件卡/动作按钮等“贴着布局边缘、不适合抬起”的按钮
  - 卡片类 / 独立按钮：可以上浮时，才用 `translateY(-2px)` 那套 hover lift
- **顶栏按钮统一走全局 `press-fx`**：不要再在 `DefaultLayout.vue` 里单独写一套 hover 阴影；本地类只保留静止态底色/边框/圆角，hover 阴影统一交给全局
- **顶栏按钮若需要保留静止态自身阴影，统一通过 CSS 变量让 hover 可覆盖**：例如 `--topbar-btn-shadow`，静止态 `box-shadow: var(--topbar-btn-shadow)`，hover 时由 `.press-fx:hover` 改写这个变量。不要在本地类里直接写死 `box-shadow ... !important`，否则会把全局 hover 阴影压没
- 文件/文件夹卡片 active：`translateY(1px) + opacity 0.93`，通过 `:active:not(:has(.fc-hover-actions:active))` 排除操作按钮点击时的下沉效果；卡片行为（布局、过渡、hover lift、active sink）统一提取至 `global.css` 的 `.fc-card` / `.folder-card`，各组件只保留 scoped 的颜色、尺寸、圆角差异
- **文件/文件夹卡片 hover 白色高亮**：`::after` 伪元素叠加 `rgba(255,255,255,0.15)`，`opacity 0→1`，`0.25s ease`，`z-index: 1`，定义在 `global.css`；内容层（文件名 `.fc-label`、类型徽章 `.fc-ext-badge` z-index:2、操作按钮 z-index:3）均高于 `::after`，白色仅覆盖缩略图/图标
- **不可拖动的卡片禁止 hover 浮起**：全局 `.fc-card:hover` 默认 `translateY(-2px)`；若卡片不支持拖动（如 Dashboard 最近文件），需在 scoped CSS 覆盖 `transform: none`，保留阴影加深和白色高亮，不产生位移
- **彩色胶囊/条 hover**：统一使用 `box-shadow: inset 0 0 0 100px rgba(255,255,255,0.45), 0 2px 6px rgba(80,90,110,0.1)`，`0.25s ease` 过渡；inset 阴影天然在内容之下，无需 z-index 操控，可覆盖 inline background。适用场景：近期节点胶囊（`.cap-row:hover .cap-capsule`，global.css 统一定义）、日历事件 chip、项目条、更多按钮、更多弹窗条目
- **勾选框视觉统一走公共令牌**：原生 checkbox、公共 Checkbox、文件多选框和项目待办框复用 `--control-checkbox-*`；16px、5px 圆角、语义边框/勾选色、无阴影。不要在产品主题、页面或局部组件重复定义勾选态颜色、阴影和外观
- **卡片拖拽统一由 Interaction Runtime 接管**：业务卡片使用 pointer 入口注册 Object、Surface、Target 和 Action；Runtime 负责阈值、代理、命中、landing、reveal、regrab 与清理，业务侧只处理数据和业务动作。原生 HTML5 `dataTransfer` 仅保留给操作系统文件上传，不用于卡片移动。
- **拖拽代理视觉由卡片结构与 Runtime 生命周期共同管理**：卡片组件提供本体材质、内容和附加交互，Runtime 控制代理快照、临时拖拽材质、相机 shell 和落地时序；不要再新增 `.phys-drag-clone` 或页面级物理样式。该短暂代理材质独立于常驻源卡片（默认无背景 blur）的表面契约。
- **卡片悬浮操作按钮是跨域契约，不是文件域私有样式**：统一定义在 `assets/styles/components/card-actions.css`（`.file-card-btn` 卡片悬浮 20×20 / `.file-list-btn` 列表行 24×24，file- 前缀仅为历史兼容）。视觉口径：实底 `--control-bg` + `backdrop-filter: blur(4px)` + `--elevation-card` 投影，`background/color 0.15s` 淡入淡出；破坏性操作加 `del`（或 `danger`）类，hover 转 `--status-danger` 红色。消费方：文件库 / Dashboard FilePanel / ProjectModal 直接挂类；画布四类卡（便签、实体贴纸、文件引用卡、项目引用卡）经 `CardAffordances.vue` 的 `:deep(button)` 复用同一口径。新卡片类型的悬浮操作按钮一律消费该契约，禁止另画透明底、无过渡的按钮；改动契约时 `card-actions.css` 与 `CardAffordances.vue` 两处声明同步，归属细节见 `assets/styles/STYLE-OWNERS.md`。
- **多选拖拽的主克隆/影子叠层不叠额外 `opacity`**：曾经影子卡（`i===0`/`i===1`）各叠 `opacity: 0.55`/`0.35`、主克隆叠 `0.88`，跟卡片自身 `background` 的 `0.5` 透明度相乘后严重稀释白底（0.5×0.35≈0.18，肉眼看基本只剩玻璃感），跟单文件拖拽观感不一致。层次感（"这是叠了好几张"）已经靠位置偏移（`dx`/`dy`）、旋转（`rz`）、缩放（`sc`）、`zIndex`、`box-shadow` 表达，不需要再用透明度区分，故去掉这层额外 opacity，多选拖拽的每一层都跟单文件走同一份底色/透明度。**Runtime 拖拽代理是例外**：它是短暂的交互表面，当前仍由 Runtime/卡片规则协调 blur；常驻源卡片保持无背景 blur。

---

## 五、核心页面与组件

### 导航结构

```
侧边栏（200px）
├── Logo
├── 工作台
│   ├── 总览（默认页）
│   ├── 项目
│   ├── 日历
│   └── 任务
├── 资源
│   ├── 文件库
│   ├── 客户
│   └── 报表
├── 通知（带角标，点击弹出 Teleport 小窗）
└── 用户卡片（点击展开：个人资料 / 偏好设置 / 退出）
```

**通知弹窗**：
- 触发：点击通知导航按钮（非 router-link），弹出 `position: fixed` 小窗位于侧边栏右侧
- 内容：最近通知列表（截稿提醒 / 阶段推进），彩点区分项目，支持单条点击已读 + 全部已读
- 关闭：click-outside（`document.addEventListener('click', closeAll)`）
- 动画：`notif-pop`（`translateX(-8px) scale(0.97)` → 展开，spring 曲线）

### 顶栏

- 左：页面标题 + 日期/星期（不含"你好"等问候语）
- 中：搜索框
- 右：上传文件按钮 + 新建项目按钮

### 自定义 DatePicker 组件

`components/common/DatePicker.vue`，全局复用于 NewProjectModal、ProjectModal、Calendar 添加事件弹窗。

- `v-model`：ISO 日期字符串（`YYYY-MM-DD`）
- 弹窗使用 `<Teleport to="body">`，通过 `getBoundingClientRect()` 定位
- 样式：半透明面板（`rgba(255,255,255,0.66)` + `blur(24px)`，浮层弹窗独立使用 backdrop-filter），月份导航 + 7列日期网格 + 快捷操作（今天 / 清除）
- 选中日：`linear-gradient(135deg, #7b7fb2, #9590c4)` 渐变背景；今日：`rgba(123,127,178,0.15)` 浅紫高亮
- 动画：`dp-pop`（scale + translateY，spring 曲线）
- 点击外部关闭：`document.addEventListener('click', handler, true)` capture 阶段

### DateSpanPicker 组件

`components/common/DateSpanPicker.vue`，项目周期选择器（开始日 + 截止日）。

- 日期展示格式：`M/D`，仅当年份**非当前年**时才前缀完整年份 `YYYY/M/D`（跨年项目才显示年份，同年不冗余展示）
  ```js
  function fmt(iso) {
    if (!iso) return ''
    const d = new Date(iso + 'T00:00:00')
    const base = `${d.getMonth()+1}/${d.getDate()}`
    return d.getFullYear() !== todayYear ? `${d.getFullYear()}/${base}` : base
  }
  ```

### Dashboard 总览

- **4 张统计卡片**：年度项目数（`totalCount`）/ 进行中（`activeCount`）/ 即将到期（`upcomingCount`，7天内截稿）/ 文件总数
- **项目列表**：阶段流 + 全宽进度条 + 截稿日 + 状态标签；已完成项目最多显示最近 2 条（按截稿日排序）
  - 项目名颜色：`darkenHex(color, 0.40)`（比胶囊标题 0.60 更深），`font-weight: 500`，两处（Dashboard + 看板卡片）统一
  - 行间分割线：`::before` 伪元素，`top: -3px` 居中于 `gap: 5px` 间隙，`rgba(0,0,0,0.1)`，左右各缩进 8px
  - 行 hover：`rgba(255,255,255,0.65)` 白色背景 + 外描边 `box-shadow: 0 0 0 1px rgba(255,255,255,0.8)` + 阴影 `0 2px 8px rgba(80,90,110,0.05)` + 顶边高光 `inset 0 1px 0 rgba(255,255,255,0.6)`，`0.25s ease` 淡入淡出
- **日历面板（CalendarPanel）**：
  - 月视图小日历，截稿日标记，点击日期选中
  - 点击年月标签弹出快速选择器（`<Teleport to="body">`）
  - 6行月份（42天）时日期格 `aspect-ratio` 从 `1` 改为 `6/5`（格高缩减为原来的 5/6），保持面板整体高度不变，近期节点列表不受限制始终全部显示
- **最近文件（FilePanel）**：`repeat(auto-fill, minmax(130px, 1fr))` 多列网格，卡片显示文件类型标签（ext badge）、项目彩点、文件名、大小、日期。含拖拽上传区。文件数量通过 `ResizeObserver` 动态计算，始终填满**恰好一行**：`displayCount = colCount - 1`（上传按钮占最后一格），列数公式 `Math.floor((panelWidth - 32) / 138)`

### 项目页（看板）

- **3 列看板**：待开始 / 进行中 / 已完成
- 看板整体高度：`calc(100vh - 152px)`，各列 `overflow-y: auto` 内部滚动，卡片 `flex-shrink: 0` 防止压缩
- **ProjectCard**：卡片背景 `linear-gradient(to right, rgba(255,255,255,0.9) 0%, rgba(255,255,255,1) 40%), ${project.color}`，左侧透出项目色，右侧纯白；显示开始日期→截稿日期 range、阶段点进度、截稿倒计时
  - 项目名颜色：`darkenHex(color, 0.40)`，`font-weight: 500`
  - hover：`::after` 伪元素叠加 `linear-gradient(to top, rgba(255,255,255,0.25), rgba(255,255,255,0.05))`，`opacity 0→1`，`0.3s cubic-bezier(0.34,1.2,0.64,1)` 与上移动画同步
- 拖拽卡片可切换列（`emit('drop-project', { projectId, targetStatus })`）
- 点击卡片打开 ProjectModal

### ProjectModal（项目编辑弹窗）

`900×680px` 固定尺寸，`display: grid; grid-template-columns: 320px 1fr`。

**左栏结构**（从上到下）：

| 区块 | 说明 |
|------|------|
| `proj-header`（52px 固定） | 项目名（可内联点击编辑）+ 3px 进度条（底部）+ 右侧百分比绝对定位 |
| `left-content`（flex:1 可滚动） | section + col-divider 模式，依次：客户 / 日期 / 看板状态 / 配色 / 阶段 / 备注 |
| 删除按钮 | `position: absolute; bottom: 14px; right: 14px`，琥珀色 |

**表单控件**：

- **字段标题交互（全站规范）**：文本、数字、日期、邮箱、URL、密码等输入框的标题与控件分开布局；点击标题不应触发控件聚焦。不要用包裹输入框的 `<label>` 或指向输入框的 `<label for>` 实现布局，改用 `aria-label` / `aria-labelledby` 提供可访问名称。复选框和单选框保留 label 可点击语义。全局回归由 `apps/ui/tests/forms/field-label-focus.test.ts` 扫描所有 Vue 页面。
- `field-input`：`padding: 9px 12px; border-radius: 8px; background: rgba(255,255,255,0.6); border: 1px solid rgba(0,0,0,0.1)`，focus 时使用 `--input-border-focus` 高亮描边
- `section-label`：`10px / 600 / uppercase / letter-spacing: 0.07em`，小型大写标题
- `col-divider`：`border-top: 1px solid rgba(0,0,0,0.07)`，区块间水平线
- `color-chip`：`22px` 圆，渐变背景，选中 `border: 2px solid #fff + box-shadow: 0 0 0 2px rgba(0,0,0,0.18)`
- `status-btn`：`padding: 5px 12px; font-size: 12px; border-radius: 20px; gap: 6px`，三态（待开始红·进行中橙·已完成绿），选中态对应颜色加 `background + border-color`

**阶段编辑器**：

- 节点球平面化：`22px` 圆，`border: 1.5px solid rgba(0,0,0,0.12); background: rgba(0,0,0,0.08)`
- done（`i < activeStageIdx`）：绿色填充 `var(--color-success)`；active（`i === activeStageIdx`）：项目色通过 inline `:style` 注入，**不在 CSS class 里写 background**（否则与 inline style 单帧冲突产生闪烁）
- 状态由**位置索引**（v-for 的 `i`）决定，不跟随 key——拖动重排只移动标签名，球的 done/active 位置不变
- 拖动 ghost：仅标签文字 + 全宽背景条，无球，无旋转
- 拖动解耦：`stageDrag.active = false` 必须在 `commitStageDrag()` 前执行，防止 `displayStages` 对已提交数据二次重排

**阶段待办事项**：

- 每个阶段下方常驻待办列表，数据结构 `{ key, label, todos: [{ id, text, done }] }` 存入 `stages_json`，无需新增数据表
- 待办增删改走独立 `saveTodos()` 直接调 `projectsApi.update({ stages, progress })`，绕过 `updateStages()` 的 `currentStage` 重算逻辑，防止进度被意外重置
- 阶段间分割线（`border-bottom` on `.todo-list`），最后一个阶段不加线；待办间分割线用 `.todo-item + .todo-item { border-top }` 相邻选择器，最后一条与「添加待办」按钮之间无线
- 「添加待办」按钮：`1px dashed` 虚线外框，hover 变主色，样式与「新建文件夹」按钮一致
- 待办重命名输入框：`border: 1.5px solid transparent` 占位（防文字偏移）；focus 时显示白底 + 紫色描边 `rgba(123,127,178,0.45)` + 外发光，与项目名重命名风格一致

**进度细分规则**：

| 场景 | 进度计算 |
|------|---------|
| 当前阶段**无**待办 | `(idx + 1) / totalStages × 100`（整阶段计入） |
| 当前阶段**有**待办 | `idx / totalStages × 100 + completedTodos / totalTodos / totalStages × 100` |

- `calcProgress(stages, currentStageKey)` 函数同时在 ProjectModal 和 ProjectCard 中使用，确保编辑弹窗头部进度条与看板卡片进度条数值一致
- 切换阶段或勾选/取消待办后均实时更新 `stageProgress ref` 并持久化 `progress` 字段至后端

**响应式 ref**：`localName`、`localColor`、`localCurrentStage`、`activeStageIdx`、`stageProgress` 均为独立 ref，在 `watch(project.id)` 时初始化，点击立即更新不等 props 刷新。

**右栏**：文件区，见文件库章节（ProjectModal 使用缩小参数版本）。

### NewProjectModal（新建项目弹窗）

`700px` 宽，两栏布局：左栏（客户 / 项目周期 / 看板状态 / 配色 / 备注）+ 右栏（阶段 + 模板）。

- 默认截止日期：一周后（`weekLaterIso()`）
- 默认阶段：读取 store 中最近一个项目的阶段列表；若无历史项目则用 `['计划', '执行', '交付']`
- 阶段模板：`useStageTemplates` composable，内置三个默认模板，用户可保存/删除/重命名，持久化至后端用户偏好；模板存储完整 `{ label, todos }` 对象，保存时保留待办内容，模板预览仅展示阶段名称
- `form.stages` 为 `{ label, todos: [] }[]` 对象数组；新建/应用模板/拖拽重排均操作同一结构，`handleCreate` 传递完整对象给 store，store 写入 `stages_json` 时生成 `key` 字段
- 右栏阶段编辑器每个阶段下常驻待办区，样式与 ProjectModal 待办一致（分割线、虚线添加按钮、重命名白底描边）；「添加待办」按钮右侧对齐到输入框末尾（`margin-right: 29px`）
- 右栏无额外背景色（与左栏统一透明）

### 弹窗动画规范（BaseModal 统一管理）

所有弹窗基于 `BaseModal.vue`，**禁止**在子弹窗重复定义遮罩、动画、Esc 逻辑。

- Transition name `bm`，`:duration="200"` 定时收尾（进场根节点自身没有任何过渡属性可监听，必须显式给时长，否则 Vue 下一帧就摘掉 enter-active、玻璃 ramp 跑不完）
- **进场 = 「玻璃 ramp」，绝不动 opacity（2026-07-06 定版）**：遮罩的压暗（`background-color`）+ 模糊、浮层卡片 `.bm-card` 的 `backdrop-filter` blur 半径本身从 0 过渡到满值（`cubic-bezier(0.4,0,0.2,1)`，0.2s）。双栏弹窗的 `.panel-left` / `.modal-right` 只绘制静态 tint；ramp 规则在 `global.css`（BaseModal 的 scoped 样式够不到 slot 里的 `.bm-card`），from 态用 `!important` 压过 blur prop 写到 `.bm-card` 上的 inline 样式
  - **为什么进场禁止 opacity**：CSS 规范（filter-effects-2）里 `opacity < 1` 的元素是隔离组（backdrop root），其**子孙的 `backdrop-filter` 只能在组内采样、采不到组外的页面/窗口**。旧版把 opacity 淡入挂在卡片容器上，弹窗叠在 GuguChat 大窗口等浮动窗口上打开时，整个淡入期间玻璃面板被祖先隔离、模糊完全失效，动画结束一瞬间才"啪"地糊上（性能 trace 帧序列实测）。`will-change` 预热、延迟几帧再露出都治不了——不是算得慢，是被隔离。同理，**任何含 backdrop-filter 的玻璃元素，祖先链上都不要挂 opacity/filter/mask 类动画**
- **离场保留纯 opacity 淡出**（`cubic-bezier(0.4,0,1,1)`，0.2s）：关闭瞬间的模糊失效会被同步的淡出盖住，肉眼基本不可察，不值得再做一次反向 ramp
- **禁止 transform**：`scale` 或 `translateY` 会让含 `backdrop-filter` 的浮层元素在动画帧间产生像素跳位（GPU compositing 问题）；弹窗进出场均不使用 transform

| 弹窗 | width | height | zIndex |
|------|-------|--------|--------|
| NewProjectModal | 700px | — | 300 |
| UploadModal | 520px | — | 300 |
| ProjectModal | 900px | 680px | 200 |
| FilePreviewModal | 860px | min(90vh,880px) | 400 |

### 日历页（Calendar）

- **布局**：工具栏（年月导航 + 今天按钮）+ 主区（月视图）+ 侧栏（当天日程 + 近期截稿）
- **月视图**：
  - 日期格：`padding: 7px 6px 4px`，日期数字 24px 圆圈，今日渐变高亮（平日 `#7b7fb2→#9590c4` 紫灰，周末 `#b85c5c→#c97070` 低饱和红），选中浅紫背景
  - 项目横跨条（`bars-layer`）：`position: absolute; inset: 0` 覆盖整行，条的 top 偏移从格顶 **36px** 开始（清开 31px 的日期圆圈区域），每行间距 22px，最多显示 3 条，超出显示 `+N 更多`（可点击弹出列表）
  - 事件 chip：通过 `padding-top` 推至条下方显示（不再使用 `v-if` 隐藏），每日最多显示 `3 - 当日条数` 个 chip
  - 周行动态最小高度：`min-height: max(92px, calc(38px + var(--bar-rows, 0) * 22px + 14px))`
  - 项目条圆角：默认 0，仅在起始端 `border-radius: 99px 0 0 99px`，终止端 `0 99px 99px 0`，单日满圆 `99px`
  - **日期格 hover**：用 `mousemove` 在 `.week-row` 级别计算当前列（`Math.floor((x / width) * 7)`），设 `hoveredDateIso`，通过 `.cell-hovered` class 触发背景高亮，替代 CSS `:hover`；原因：`.bars-layer` 是 `.month-cell` 的兄弟元素，鼠标移到项目条上时 `:hover` 会丢失导致闪烁，`mousemove` 方案不受 DOM 层级影响
  - **交互元素 hover 统一**：项目条、事件 chip、更多按钮、更多弹窗条目全部使用 `inset 0 0 0 100px rgba(255,255,255,0.45)` + `0 2px 6px rgba(80,90,110,0.1)` box-shadow，`0.25s ease` 淡入淡出；多行项目条用 `hoveredBarId` ref 联动，鼠标进入任意段即高亮全部段
  - **周视图小修正（2026-07-10 定版）**：全天条 / 时间轴活动都补上“项目 / 活动”文字标签；侧栏时间列固定 `11ch` 宽度，拖拽改时间时标题不左右抖；顶部日期选中框上下内边距加到 `7px`
  - **项目条进度可视化**：背景使用进度渐变（同胶囊规范），以项目实际日期计算每周段的填充比（`barSegFill`），跨行段进度连贯；已完成区域 `accent` 32% 不透明，未完成区域 10%
- **侧栏**：
  - 当天日程：事件名 + 元信息（客户 + 类型标签）；无客户时省略分隔符 `·`；未知类型显示"事件"；卡片 hover 叠加 `rgba(255,255,255,0.2)` inset + `0 3px 10px rgba(0,0,0,0.10)` 外阴影，`0.25s ease` 淡入淡出
  - 近期截稿：项目截稿日 + 独立事件合并排序
  - 项目条目显示"项目"标签以区分普通事件
- **侧栏活动删除**：每条用户活动右侧显示删除按钮，颜色 `#b07858`（`var(--color-warning)` 系），`background: rgba(176,120,88,0.08); border: 1px solid rgba(176,120,88,0.3)`
- **编辑活动弹窗**（`add-event-popup`，`<Teleport to="body">`）：
  - 头部 `popup-header`：左侧标题 + 右侧 `popup-close-btn`（22px 圆角按钮，`PhX`，点击关闭）
  - 底部 `popup-actions`：右对齐，左"保存"（紫渐变）→ 右"删除"（`#b07858` 边框色，与侧栏删除按钮统一）
  - 删除逻辑复用 `deleteEvent()`，关闭弹窗后执行
- **年月快速选择器**：`<Teleport to="body">`，弹窗宽 220px，居中对齐锚点
- **添加事件弹窗**：`<Teleport to="body">`，包含事件名输入框 + DatePicker
- **溢出弹窗**：点击 `+N 更多` 时，以点击位置为中心弹出悬浮列表（`position: fixed`）
- **图标**：全部使用 Phosphor（`PhCaretLeft/Right`、`PhCaretDown`、`PhPlus`、`PhAlignLeft`、`PhTrash`、`PhCalendarBlank`、`PhX`），无内联 SVG

### 文件库页（Files）

- **工具栏**：项目筛选下拉 / 类型筛选下拉 / 搜索框 / 网格视图 & 列表视图切换 / 上传按钮
  - 工具栏 `position: relative; z-index: 20`，防止下拉菜单被文件卡片遮挡
- **网格视图**：`auto-fill minmax(128px, 1fr)` 卡片
  - 顶部行：ext badge + 版本号（内联在 ext 后，`v-if versions.length > 1`）+ 项目彩点
  - 卡片内容：文件名（ellipsis）/ 阶段标签 / 大小·日期
- **列表视图**：`grid-template-columns: 2fr 1.4fr 90px 72px 72px 52px` 6列
- **版本历史面板**：
  - `position: absolute; right: 0; top: 0; bottom: 0; width: 284px`，叠加在文件区上方（不改变网格宽度）
  - `.files-body` 设置 `overflow: hidden` 裁掉 `translateX(100%)` 动画时的溢出
  - 内容：文件名 / 项目·阶段 / 版本列表（最新版 primary badge）/ 上传新版本按钮
- **上传弹窗**：支持选择所属项目，文件按用户隔离存储
- **拖拽上传**：全页面拖拽遮罩（`dragCounter` 计数防误触），松开执行上传
- **文件 input**：若选中了文件则上传为新版本，否则作为新文件添加

### 自然语言管理（悬浮球）

- 右下角固定圆形按钮（`52px`，渐变背景），z-index: 1000
- 点击弹出对话浮层（`320px` 宽），z-index: 999
- 点击悬浮球或浮层外部均可关闭（capture 阶段监听）
- 咕咕回复里的 `gugu://...` markdown 动作链接（打开文件、扫码绑定等）视觉上视作**小型 press-fx 按钮**：悬停不上浮，hover 阴影与全局 `press-fx` 一致，active 仍是 `translateY(1px) + opacity 0.93`
- 这类 markdown 产出的 `<a>` 不能在模板里直接挂 class，因此在 `GuguChat.vue` 的局部 CSS 中手写同一套 hover/active 数值；改全局 `press-fx` 时，记得同步这里，别让聊天里的文件链接和顶栏/任务按钮分家
- IM 引用预览（`.msg-quoted`）默认放宽到 **最多 8 行**，字号比旧版略大，保证长引用能看出内容，不再只截 3 行

---

## 六、核心功能清单（MVP）

- [x] 项目 CRUD + 阶段管理
- [x] 可拖拽日历/排期视图
- [x] 文件上传 + 版本命名归档
- [x] 日历页面完整实现
- [x] 文件库页面完整实现
- [x] 数据库模型与 `packages/database` 的迁移及校验
- [x] 后端 CRUD API（项目/文件/事件/客户）
- [x] 前端接入真实 API
- [ ] 自然语言管理（进度查询、截稿提醒、排期建议）
- [ ] 对话记忆：用 Markdown 文件持久化项目状态
- [ ] 客户信息管理
- [ ] 通知系统后端（截稿前 48h 自动触发）

---

## 七、文案规范

### 产品称呼

- AI 助手统一称为**「咕咕」**，任何界面、提示文字、设置项中不使用「AI 助手」「机器人」「Bot」等词
- 产品名为**「咕咕」**，副品牌/域名为 www.gugugu.site

### 状态文案

- 功能尚未开放，统一显示**「咕了」**（胶囊标签形式），不使用「即将推出」「Coming Soon」「敬请期待」
- 占位说明文字应简洁自然，避免技术术语

### 禁用词汇

| 禁用 | 替代 |
|------|------|
| AI 助手 / 机器人 | 咕咕 |
| 控制 / 管理 | 设置 / 调整 |
| OpenClaw / 插件名 | 即时通讯工具 |
| 登录名 | 用户名 |

### 设置页分区逻辑

- **个人信息**：昵称（可改）在上，用户名/邮箱/UID/加入时间（只读）在下
- **账号设置**：密码修改
- **偏好设置**：外观、工作台、日历、通知
- **咕咕设置**：咕咕回复风格、即时通讯接入（OpenClaw，暂不开放）

---

## 八、设计文件

| 文件 | 说明 |
|------|------|
| `design/prototype.html` | 可交互 HTML 原型稿（Dashboard 总览） |
| `design.md` | 本文档 |

### 卡片与弹窗的独立底部操作区

- 提交表单、确认操作，以及卡片底部固定展示的详情、安装、编辑等操作，统一使用 `assets/styles/components/card-actions.css` 中的 `.app-card-actions`。
- 顶部分割线为 **1 px**，从卡片内边缘延伸至另一侧内边缘。按钮的左右、上下留白统一使用关闭按钮的 `--card-close-inset`，正文保留独立内边距。如果底栏在带水平内边距的容器里，在直接外层设置 `--card-actions-inset`，其值与该容器的水平内边距一致。
- 表单和标准按钮的单行底栏为 **59 px**，包含 34 px 控件高度、上下各 12 px 留白和 1 px 分割线。连接器、技能和定时任务等卡片的小型文字操作加用 `.app-card-actions--compact`，单行高 **37 px**，包含 24 px 控件、上下各 6 px 留白和 1 px 分割线，水平内边距沿用共享规则。底栏与卡片下沿之间不再叠加容器底部内边距。窄窗口、多语言长文案允许换行，底栏随内容增高，按钮保持同一高度。
- 列表行尾、悬浮按钮、信息卡的纯信息页脚和正文中的内联操作沿用各自的布局。

笔记、日历等卡片的悬浮删除按钮统一在悬停或键盘焦点进入时淡入，离开时淡出。按钮浮在卡片右侧，正文使用完整宽度，显隐时保持原有换行。无悬停能力的设备直接显示操作。

### 弹层关闭按钮与间距

- 居中模态框、大型预览和展开窗口使用共享 `CloseButton` 的默认样式，复用控件高度、圆角、描边和背景令牌。贴在卡片右上角时使用 `card-corner`，沿用统一的关闭按钮内边距。
- 锚定小弹层、紧凑工具窗使用 `CloseButton compact`。静止时无边框、透明底，悬停时平滑显示浅底，键盘焦点保留可见描边。
- 能用现有 `--space-*` 令牌表达的边距、内边距和间隙统一用令牌。描边、图标和控件尺寸沿用对应组件令牌。

### 搜索与 `@` 引用列表

适用于全局搜索（`GlobalSearch.vue`）、`@` / `[[` 引用补全（`ReferenceSuggestMenu.vue`）以及画布添加对象 / 定位卡片搜索（`CanvasToolbar.vue`）。

- **统一样式契约**：结果分组和行样式统一复用 `apps/ui/src/shared/assets/styles/components/search-list.css` 中的 `.search-list-group`、`.search-list-group-label`、`.search-list-item`、`.search-list-icon`、`.search-list-title`、`.search-list-sub`。禁止各弹窗另写双行卡片或独立行样式。
- **按类型分组展示**：结果必须按对象类型聚合（扁平数组使用 `apps/ui/src/shared/components/common/content/searchGroups.ts` 的 `groupSearchItems` 分组），每组顶部渲染 `.search-list-group-label` 小标题（术语统一取 `mindEditorUi.referenceTypes.*`：例如普通笔记统一称「笔记」，与「画布便签」区分）。流式文件结果也必须包在独立的「文件」分组内，不得紧贴上一个分类。
- **统一分类排序**：所有入口统一复用 `SEARCH_TYPE_ORDER` / `searchTypeRank`：`项目 (project)` → `日历/活动 (event)` → `笔记 (note)` → `画布 (canvas_note)` → `技能 (skill)` → 其他对象（`client` / `conversation` / `mcp` / `scheduled_task` 及未来新增类型）→ `文件夹 (folder)` → `文件 (file)`，文件始终位于最后。
- **统一单行排版**：每行固定高度 **34 px**，左到右依次为 `14 px` 类型图标、主标题（`13 px`，单行省略）和右对齐次要信息（`12 px`，单行省略，如所属项目、路径或日期；类型已在分组标题表达，不再在副标题里重复写类型名）。
- **统一类型图标**：所有类型图标一律通过 `ReferenceTypeIcon.vue` 与 `referenceIconPaths.ts`（Phosphor bold path 口径）渲染；新增可搜索/可引用类型时必须先补齐 `MIND_REF_TYPE_ICON_PATH`，不得依赖 fallback 图标混用不同线条风格。
- **渐进加载状态**：加载中 / 部分未完成提示统一复用 `SearchStatus.vue`，固定放在结果列表底部；滚动结果区与搜索输入框之间保留 `var(--space-xs)` 间距，避免滚动时内容紧贴输入框底边。
- **锚定弹窗定位稳定性**：向 `PopupMenu` 传动态样式对象时，组件不得在重渲染阶段误删已计算的定位属性（`top` / `left` / `width` 等）。
