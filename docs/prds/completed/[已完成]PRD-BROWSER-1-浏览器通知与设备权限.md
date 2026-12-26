# PRD-BROWSER-1：浏览器通知与设备权限

> 状态：✅ 已完成。用户已确认通知权限可用，取消原定位工具、坐标采集和跨端定位回执需求。
> 创建：2026-10-19
> 最近更新：2026-12-26

## 1. 交付范围

[通知设置](../../../apps/ui/src/shared/components/common/profile/ProfileNotificationsPane.vue)管理当前设备的提示音和通知开关。聊天与站内提醒共用设备偏好。仅在用户主动开启时申请授权，权限被拒绝或环境不支持时保持关闭。浏览器使用 Notification API，桌面通过宿主投递。页面关闭后的通用 Web Push 不在本次范围。

## 2. 行为与边界

[消息提醒](../../../apps/ui/src/shared/utils/chatReplySound.ts)在窗口聚焦时抑制系统横幅。通知不包含聊天正文。点击后聚焦应用并打开对应入口。聊天按运行去重，[站内通知](../../../apps/ui/src/shared/stores/ui.ts)按账号生命周期内最近 1000 个通知 ID 去重。登录补弹保留站内气泡，不补发系统横幅。切换账号关闭旧通知并清空记录。

## 3. 验收依据

- [权限与聚焦回归](../../../apps/ui/tests/profile/ProfileNotificationsPane.test.ts)覆盖主动授权、拒绝、前台抑制和账号切换。
- [站内通知回归](../../../apps/ui/tests/profile/inboxNotification.test.ts)覆盖登录补弹、实时重放及账号间相同 ID。
