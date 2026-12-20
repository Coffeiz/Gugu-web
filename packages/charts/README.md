# @gugu/charts

共享图表源文本处理、主题与 SVG 布局规则。浏览器预览和服务端出图应先核对同一份输入与主题，再分别检查渲染环境。

| 入口 | 用途 |
| --- | --- |
| [主入口](src/index.ts) | Mermaid 源文本预处理、标签恢复与 SVG 样式修正 |
| [主题](src/theme.ts) | 对齐主题色，避免宿主单独维护配色 |
| [Node 渲染](src/render.ts) | 通过 `@gugu/charts/render` 创建渲染器，启动独立 [Worker](src/worker.ts) |

Node 渲染入口依赖子进程，浏览器只引入所需的共享模块。排查长标签溢出时，对照预处理结果、字体、SVG 文本边界和最终导出尺寸。

在仓库根目录运行 `corepack pnpm --filter @gugu/charts test`。测试脚本会先构建包含 Worker 的制品。
