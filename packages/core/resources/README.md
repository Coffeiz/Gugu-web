# Agent 内置资源

- `prompts/` 保存默认提示词。Core 按文件名读取，`prompts/im/` 包含 IM 群聊与成员记忆相关模板。
- `skills/` 保存内置技能正文。Core 构建时将其打包为内置技能模块，Agent 按技能加载流程读取。

桌面端构建从 `prompts/` 复制模板到 Agent 运行模块旁的 `agent-prompts/`，沿用 sidecar 的运行目录。Web Host 直接读取 Core 随版本发布的模板。个人 Persona 由用户偏好配置。

维护默认行为时在此处修改源文件。用户安装的技能由运行时数据目录管理。

`retrieval.md` 已退役。检索规则由默认提示词、人格提示词和对应技能维护。旧覆盖文件保留在部署的数据目录中。
