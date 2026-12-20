# Changesets

每个需要发布的 PR 用 `pnpm exec changeset` 选择包和升版幅度，编辑生成的 `.changeset/*.md` 后一起提交。也可直接新建唯一文件名的 Markdown。兼容修复选 `patch`，兼容新增选 `minor`，不兼容变更选 `major`。同一发布单元取最高级别。纯维护改动可在 PR 说明免写原因。

示例采用统一命名后的桌面包名。请使用当前分支对应应用的 `package.json` 中的 `name`，并核对 `.changeset/config.json` 的固定版本组。

```md
---
"@gugu/desktop": patch
---

- Fixes | Restore the selected language after login. | 登录后恢复已选语言。
```

每条独占一行，按 `- 英文分类 | 英文说明 | 中文说明` 填写，正文避免使用竖线。分类可选 New Features、Improvements、Fixes、Contributors、Feedback & Issue Reporters。归档时按此顺序分组，省略空分类，英文在前，中文在后。用 `pnpm release:check` 校验。语义和署名需人工核对。

使用仓库的 `pnpm release:version` 预览，确认后追加 `--write`。直接执行 `changeset version` 会绕过根日志和仓库校验。私有应用不执行 `changeset publish`。

详见[发布规范](../docs/ops/release.md)。
