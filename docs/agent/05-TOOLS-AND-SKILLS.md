# 工具与技能

[目录](00-INDEX.md) · [English](en/05-TOOLS-AND-SKILLS.md)

## 从注册到执行

1. 在 [tools/](../../packages/core/src/agent/tools/README.md) 的领域组定义工具、参数、执行端口和副作用分类。宿主提供当前平台可以执行的端口，场景再依据可信身份、配置和授权限制可见范围。
2. [capabilities/](../../packages/core/src/agent/capabilities/) 从本轮可用定义生成工具声明和可检索目录。`search_tools` 可以按名称或关键字发现工具。精确名称被拒绝时，先核对该 Run 的目录和权限，再看模型绑定及宿主端口。
3. 工具简介用于发现。需要完整参数时按返回的 Schema 调用。执行器会重新校验能力、参数、取消状态和执行权。危险操作要绑定具体目标和可信确认；仅标记为写操作不能替代确认。
4. 返回结果时保留调用关联。写入结果未知时查询回执和目标状态，避免重复写入。原始异常和凭据不得进入可见错误。

## 技能来源与目录

[技能规范](../../packages/core/src/agent/skills/README.md)约定内置技能随 Core 发布。文件技能以 `SKILL.md` 为入口，通过 frontmatter 声明 `name`、`description` 等信息。`use_skill` 按需读取已授权正文；`related_tools` 提供提示，不能授权工具。

| 来源 | 用户数据根目录下的位置 | Web Shell 只读视图 |
| --- | --- | --- |
| 自建 | `.agent/skills/user/<slug>/` | `/skills/user/<slug>/` |
| ClawHub | `.agent/skills/clawhub/<slug>/` | `/skills/clawhub/<slug>/` |

桌面使用当前账号的实际目录。加载前后核对来源、启用状态和 owner；群聊不能借用主人的私有文件技能。创建、更新和删除走共享文件技能服务，保留文件事务及撤销记录。

## 验证

分别验证 Web、桌面、已验证主人的 IM 私聊与群聊，以及普通成员。新增能力时同时检查发现、完整 Schema、实际调用和撤权。涉及付费或外部写入的测试使用受控替身。检查 [LoopScope](11-LOOPSCOPE.md) 中的工具目录与实际请求即可验证发现链路。
