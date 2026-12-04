# i18n 目录与编写规范

本目录管理咕咕 2.0 Web 和桌面共用的界面文案与语言注册。SaaS Web 也使用此注册表，SaaS Admin 的专用词条由其自身仓库维护。组件通过 `vue-i18n` 读取文案。

## 目录结构

```text
i18n/
├── sections/
│   ├── account/          # 账号、个人设置、订阅和隐私
│   ├── admin/            # 后台导航、配置和运维
│   ├── agent/            # 聊天、记忆、人格和工具名称
│   ├── desktop/          # 桌面设置、引导和开发工具
│   ├── shared/           # 跨页面通用文案和兼容补丁
│   └── workspace/        # 项目、文件、日历、画布和终端
├── messages.ts           # 组装所有语言消息
├── registry.ts           # 唯一语言注册入口
├── index.ts              # i18n 实例与语言切换 API
└── types.ts              # 语言与语言选项
```

## 编写规范

### 新增文案

1. 按页面或功能将文案放入对应的 `sections/<domain>/<feature>.ts`。
2. 同时补充 `zh-CN`、`ja-JP` 和 `en-US` 三种语言。
3. 保持三种语言的 key 名称和嵌套结构一致。
4. `messages.ts` 只负责导入、组装、应用 patch 和导出类型，不直接写 UI 文案。
5. 跨页面通用文案放入 `sections/shared/ui.ts`。现有兼容补丁由 `sections/shared/compatibility.ts` 维护。

与 LoopScope 一致，每个 section 在同一个文件内按语言组织。

```ts
export const exampleUi = {
  'zh-CN': { title: '示例', save: '保存' },
  'ja-JP': { title: '例', save: '保存' },
  'en-US': { title: 'Example', save: 'Save' },
} as const
```

### Key 命名

- 使用稳定、可读、描述用途的 camelCase，例如 `saveSuccess`、`smtpPasswordKeep`。
- 按功能对象分组，例如 `profileToolUi.smtpTest`。
- 不使用中文、拼音、数字序号或视觉位置命名，例如 `button2`、`左侧标题`。
- 同一语义复用已有 key；只有语气、上下文或参数不同才新增 key。
- 参数使用 vue-i18n 插值，不拼接用户输入。

### 文案内容

- 中文使用简体中文；英文和日文需表达自然含义，不机械逐字翻译。
- 保留产品名、API 名、文件名、命令和技术标识的原文格式。
- 文案保持简短，按钮优先使用动词，提示只保留必要信息。
- 标点、空格、大小写和换行应符合目标语言习惯。
- 不写入 token、密钥、邮箱、真实用户名或其他用户数据。
- 不把 HTML 拼进文案，需要格式化时使用受控插值或安全渲染组件。

### 组件使用

组件、composable 和 service 使用 `$t` 或 `useI18n()`，不直接导入 `sections/` 下的词条文件，也不在模板或脚本中硬编码面向用户的文案。错误、成功和确认提示同样必须使用 i18n。

### Agent 工具名称

工具气泡与 IM 回执共用 Core 的 `agent/sessions/tool-labels.ts`，前端经 `sections/agent/toolNames.ts` 导入，按 `zh-CN`、`ja-JP`、`en-US` 三种语言维护，key 必须与后端稳定的 `Tool.name` 一致。`Tool.name` 是机器标识，不得翻译；`Tool.label` 只作为无法使用前端 i18n 时的 fallback。

对于 `call_tool` 这类固定 Adapter，组件必须先解析事件参数中的实际工具名，再查找 `toolNames.<name>`；不能显示 Adapter 名 `call_tool`。历史事件也只依赖稳定工具名，切换语言后应能重新渲染。新增工具必须同时补齐三种语言，并通过 i18n key 扫描、类型检查和相关 UI 测试。

## 校验与提交流程

测试位于 `apps/ui/tests/i18n/`，覆盖注册、三语完整性和实际代码引用。仅调整目录时应保留运行时 key、插值参数和兼容覆盖顺序。

在 `apps/ui/` 目录执行：

```bash
corepack pnpm i18n:scan
corepack pnpm test:run tests/i18n
corepack pnpm typecheck
corepack pnpm build
```

提交前确认三种语言的 key 集合一致、没有硬编码文案或错误语言路径、`messages.ts` 仍只负责组装，并通过 `git diff --check`。
