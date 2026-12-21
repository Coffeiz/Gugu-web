# 工作区工具

组入口见 [index.ts](./index.ts)。[工具开发规范](../README.md) 定义共同的参数校验、能力装配、授权和错误处理。

## 工作区生命周期

工作区没有启停状态。文件库和会话选择器使用同一份工作区记录。桌面端移除本地目录绑定时保留原文件，Web Host 删除文件库目录前应确认文件及关联影响。项目解除关联会保留工作区，切回个人文件只解除当前会话的绑定。实际访问仍校验归属和目录可用性。

PostgreSQL 迁移 `0081_workspace_lifecycle` 保留原工作区 ID、名称、文件和关联，原停用工作区恢复为普通工作区。依赖原停用工作区的定时任务会暂停并保留绑定，经检查后可手动恢复。桌面端原生目录无需迁移。

## 返回与权限

查询返回可用工作区声明。工作区 ID、项目 ID、物理目录分别有独立身份；项目绑定返回输入标识及 `changed`。更新返回完整 owner 限定投影，修改通过事务收据恢复。

## 工具契约

### `list_workspaces`



[字段契约](./index.ts#L19) · read。

参数及返回值见上述契约和工具实现。

### `get_workspace`



[字段契约](./index.ts#L19) · read。

| 参数 | 校验规则 |
| --- | --- |
| `workspace_id` | `workspaceId` |

### `set_project_workspace`

将已登记的文件库工作区关联到项目并设为当前文件目录。bound=false 解除关联，若解除的是当前目录，项目回到内置项目文件目录。先用 list_workspaces 获取 workspace_id。

实现与返回契约见 [createProjectWorkspaceBindingTool](./index.ts#L48)。执行类型为 `write`。

| 参数 | 校验规则 |
| --- | --- |
| `project_id` | `z.number().int().positive().safe()` |
| `workspace_id` | `workspaceId` |
| `bound` | `z.boolean()` |

### `create_workspace`

创建文件库顶层工作区。使用 set_project_workspace 将已有工作区绑定到项目。

实现与返回契约见 [createWorkspaceTool](./index.ts#L93)。执行类型为 `write`。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `workspace_name` | 是 | `type='string'`，`minLength=1`，`maxLength=200` |
| `kind` | 是 | `type='string'`，`enum=['directory']` |

### `update_workspace`

修改工作区显示名；目录工作区同步显示名，不改变物理路径或绑定。

实现与返回契约见 [createWorkspaceUpdateTool](./index.ts#L153)。执行类型为 `write`。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `workspace_id` | 是 | `type='integer'` |
| `workspace_name` | 是 | `type='string'`，`maxLength=200` |
