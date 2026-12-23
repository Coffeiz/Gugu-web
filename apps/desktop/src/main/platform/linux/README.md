# 桌面端 Linux 平台适配（规划）

本目录用于承接 `gugu-desktop` 在 Linux 桌面环境下的平台专属实现，与同级的 `macos/`、`windows/` 保持相同的 `Platform` 契约（见 [contracts.ts](../contracts.ts) 与 [index.ts](../index.ts)）。

> **当前状态**：架构规划阶段，尚未接入构建与运行时。

---

## 目标架构

总体原则是 **「上层复用桌面端，沙盒复用 Web Host 的 Linux 实现，仅在平台适配层补差异」**：

```text
apps/ui (共享 UI) + packages/core (共享 Core / SQLite / Agent 工具)
  └── apps/desktop 主进程
        ├── 凭据存储：复用现有 safeStorage 策略（gnome_libsecret / kwallet，拒绝 basic_text）
        ├── 沙盒执行：复用 packages/sandbox/src/linux/bubblewrap（不复用 macOS MXC）
        └── platform/linux：本目录负责 Linux 桌面专属适配
```

---

## 各层方案与能力清单

| 能力域 | 目标方案 | 说明 |
|---|---|---|
| **UI / Core / SQLite / Agent 工具** | 直接复用现有桌面端 | 业务规则、数据契约和界面组件保持双端同源。 |
| **沙盒执行（Shell / 文件隔离）** | 复用 `packages/sandbox/src/linux/bubblewrap` | 拥有独立目录视图、网络命名空间、代理控制、超时与进程组回收；禁止在 Linux 上选择桌面 MXC 后端。 |
| **凭据与密钥存储** | 复用现有 `auth/store.ts` 策略 | 已支持 `gnome_libsecret` / `kwallet` / `kwallet5` / `kwallet6`；若回退到 `basic_text` 明文后端，保持拒绝并给出清晰引导。 |
| **文件对话框 / 回收站 / 文件管理器定位** | Electron 原生 API + Linux 适配 | 优先使用 Electron `dialog`、`shell.trashItem`、`shell.showItemInFolder` 等跨平台接口，差异集中在适配层收口。 |
| **远程文件系统检测** | 在本目录补充 Linux 实现 | 对齐 `remote-filesystem.ts` 契约，识别 NFS / CIFS / SMB 等挂载，避免将远端路径误作本地高速磁盘。 |
| **媒体工具与依赖** | 按架构补充 Linux 制品 | 后续在 `media-tools.ts` 扩展 Linux 架构支持，与 `darwin-arm64`、`win32-x64` 同口径校验。 |
| **打包与更新** | 优先 `AppImage` + `.deb` | 在 `electron-builder` 配置及 `updater/releases.ts` 增加 Linux target（如 `linux-x64`，按需扩展 `linux-arm64`）。 |
| **macOS 专属能力** | 显式跳过/降级 | EventKit 系统日历、Apple Maps 链接、macOS SMB 工作区探测等不迁移至 Linux，UI 按能力探测隐藏或提示。 |

---

## 前置约束与已知风险

1. **`bubblewrap` 与用户命名空间**：
   - 目标系统需具备 `bwrap` 且允许非特权用户命名空间（部分新发行版如 Ubuntu 24.04+ 默认受 AppArmor 限制）。
   - 启动或执行沙盒命令前应进行显式自检；不可用时给出可读原因与配置指引，不得静默降级为无隔离执行。
2. **Wayland 与 X11 差异**：
   - 全局快捷键、咕咕球浮窗（置顶 / 透明 / 拖拽）、剪贴板与系统托盘在 Wayland 与 X11 下行为存在差异，需在验收阶段分别标注支持矩阵。
3. **无密钥环桌面环境**：
   - 极简窗口管理器或未启动 GNOME Keyring / KWallet 的环境下，现有安全策略会拒绝明文落盘；界面需明确提示用户启用系统密钥环。

---

## 接入步骤（后续实施参考）

1. 在本目录实现 `linuxPlatform` 并在 [index.ts](../index.ts) 注册 `process.platform === 'linux'` 分支。
2. 为桌面主进程接入 `packages/sandbox/src/linux/bubblewrap` 执行适配器及启动自检。
3. 补齐 Linux 远程文件系统检测与路径/权限边界测试。
4. 配置 `electron-builder` 的 Linux target（`AppImage` / `.deb`）与 `updater/releases.ts` 发行目标。
5. 在真实 Linux 桌面环境（X11 与 Wayland）完成冒烟与沙盒隔离验收。
