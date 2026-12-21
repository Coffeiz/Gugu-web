# @gugu/fs

供 Node.js 宿主在已授权目录中操作文件。通过 `@gugu/fs/node` 使用[公开实现](src/node.ts)。工作区选择、账号归属和操作权限由调用方先行校验。

- 读取时向 `openLocalFile` 传入可信根目录和相对路径。路径按斜杠分段，拒绝空段、父目录跳转和反斜杠。调用方负责关闭返回的文件句柄。
- 枚举使用 `listLocalDirectory`，写入可用 `writeLocalFile` 或流式入口。需要分阶段落盘时核对暂存和完成步骤的失败处理。
- 遇到 `UnsafeLocalPathError` 时停止操作。不要改用未经授权的绝对路径重试。

存储与业务记录的关系见[文件生命周期](../../docs/backend/storage.md)。在仓库根目录运行 `corepack pnpm --filter @gugu/fs test`。
