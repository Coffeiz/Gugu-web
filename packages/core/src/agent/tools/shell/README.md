# Shell工具

组入口见 [index.ts](./index.ts)。[工具开发规范](../README.md) 定义共同的参数校验、能力装配、授权和错误处理。

## 返回与权限

执行范围取自可信宿主，依照沙盒、已授权工作区和系统范围分别校验。结果与错误由宿主端口按共享工具契约投影。

## 工具契约

### `shell`



实现与返回契约见 [createAgentShellTool](./index.ts#L24)。执行类型为 `write`。 执行前需要确认。

| 参数 | 必填 | 类型与约束 |
| --- | --- | --- |
| `command` | 是 | `type='string'`，`minLength=1`，`maxLength=16_384` |
| `cwd` | 否 | Web Host 字段，默认 `.`，最多 4096 字符 |
| `workdir` | 否 | 桌面会话字段，默认使用当前工作区，最多 4096 字符 |
| `timeout` | 否 | `type='number'`，单位为秒，`default=180`，`minimum=0.1`，`maximum=300` |
| `max_output_chars` | 否 | `type='integer'`，`default=12_000`，`minimum=1`，`maximum=120_000` |

桌面聊天会话默认使用本机执行。普通模式下首次确认后可在同一会话复用授权 30 分钟，自动批准模式跳过确认。工作区外的绝对路径可直接写在命令里。使用 `/shell isolated` 切换为隔离执行、`/shell local` 切回本机执行，或用 `/shell status` 查询模式。隔离模式中的 `workdir` 必须位于会话工作区内。切换后旧的本机执行授权失效。

Windows 本机 Shell 使用 PowerShell，隔离 Shell 使用 CMD。传入绝对 `workdir` 时，使用盘符完整路径或完整 UNC 共享路径。工作区内也可使用相对路径。
