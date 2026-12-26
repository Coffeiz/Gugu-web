# 桌面端本地凭据加密与恢复策略

## 统一加密实现

桌面端所有本地敏感配置与信封加密（模型配置、辅助模型、远程账号会话与资料、邮箱账号、IM 机器人 Token、IM 收件信封、流式投影与附件密封等）统一使用 `apps/desktop/src/main/modules/auth/store.ts` 导出的：

- `createLocalDesktopEncryption(directory)`：基于数据目录 `.credential-key`（32 字节随机主密钥，文件权限 `0o600`，并发安全原子创建）的 **AES-256-GCM** 加密，密文前缀为 `GUGU_ENC_V1:`。
- `createEncryptedDesktopStore(directory, filename, encryption, parse, { onUnreadable })`：使用同一主密钥并把 `filename` 作为 GCM AAD，防止不同配置文件密文互换；第 5 个参数 `onUnreadable` 为**必填、无默认值**，在编译期强制区分两类存储语义。

## 为什么不强依赖 Electron `safeStorage`

- macOS 上 Electron `safeStorage` 的 Keychain 条目绑定**应用显示名称**与**代码签名**；应用改名（如测试名切为正式名）或未签名重打包会导致旧凭据无法解密，甚至造成设置页面锁死。
- Linux 无桌面密钥环环境下 `safeStorage` 可能直接不可用。
- 统一为本地 `0o600` 主密钥后，macOS / Windows / Linux 行为完全一致，与 Codex CLI 的 file 兜底和 MiniMax Code 的本地文件策略保持同类思路。

## 统一写入与运行态恢复策略（防死循环）

- **主凭据（`onUnreadable: 'throw'`）**：模型配置、辅助模型、远程会话、保存密码、邮箱账号与版本密钥、各 IM 主连接配置（`im-telegram`、`im-qq`、`im-feishu`、`im-wechat`）。
  - `store.read()` 遇到非 `GUGU_ENC_V1:` 或解密失败时保持严格报错（`DesktopError('credential_store', '本地凭据无法解密（可能因应用名称或密钥变更），请重新配置或重新登录')`），**不静默删除文件**。
  - 所有覆盖/保存凭据的写路径统一调用 `readEncryptedStoreOrReset(store, fallback)`：若旧文件无法解密，先备份为 `<filename>.<timestamp>.<uuid>.bak` 再清理原文件，随后以新主密钥格式重新写入用户提交的配置。
- **运行态状态与缓存（`onUnreadable: 'reset'`）**：IM 引用索引（`im-qq-references`）、群聊延迟状态（`im-pending-asks`）、Telegram 收件箱（`im-telegram-inbox-*`）、微信轮询游标与主动投递凭据（`im-wechat-cursor-*`、`im-wechat-scheduled-reach`）、邮件缓存（`mail-read-cache`）、通知快照（`remote-notifications`）、记忆同步状态（`memory-sync`）、统计队列（`feature-usage-outbox`）、账号资料与上次登录缓存等。
  - `store.read()` 遇到旧格式或损坏文件时自动备份并重置为 `null`，避免单个坏缓存拖垮消息收发或启动。
- **聚合读取故障隔离**：汇总多通道状态的入口（如 `agent.im.snapshot`）一律使用 `Promise.allSettled` 单项容错，单个未重连或损坏通道不得导致全局对话 `prepare` 阶段失败。
- **前端展示**：设置面板遇到 `credential_store` 加载错误时保留错误提示横幅，同时不得隐藏配置分组与「添加 / 重新配置」入口。
- **不做跨格式旧兼容**：不保留旧版 `safeStorage` 的长期兼容或自动迁移分支。

## 升级与备份边界

应用目录与账号目录可能各有自己的 `.credential-key`。完整目录副本可能同时包含密文与解密密钥，应当按凭据保护。备份使用独立的加密存储，限制读取权限，保留隐藏文件。恢复时核对密钥与数据是否来自同一份备份。

旧版升级前先完成待确认操作、IM 收件与群聊延迟回复，记录仍需跟进的请求。旧格式的延迟状态可能备份后重置，尚未创建运行且确认无法解密的收件会被拒绝。重新连接不会自动补发这两类消息。对已启动或投递结果未知的任务，先查会话与收件端，再决定是否重试。

## 新增加密存储 / 变更密钥验收清单

1. 新增 `createEncryptedDesktopStore` 调用时必须明确选择 `onUnreadable: 'throw'` 或 `'reset'`。
2. 若选择 `'throw'`，核对保存/重连路径是否走 `readEncryptedStoreOrReset` 或直接覆盖写入，且设置页出错时仍允许重新输入保存。
3. 若涉及跨模块聚合读取，确认使用 `Promise.allSettled` 或逐项隔离。
4. 在坏密文/旧格式字节回归中验证运行态存储可自愈且主凭据重存成功。
