# Channels

[Index](00-INDEX.md) · [简体中文](../08-CHANNELS.md)

Web and Desktop use the shared chat service. QQ, WeChat, Feishu and Telegram use [Gateway](../../../packages/gateway/) and host adapters for platform transport, quotes, attachments and delivery.

1. Parse the event and check deduplication records.
2. Resolve the bound bot, verified owner, chat type, sender and session. Display names and forwarded text cannot establish owner identity.
3. Apply chat settings and [group attention](12-GROUP-AUTO-REPLY-ALGORITHM.md). An admitted Run can still remain silent.
4. The [IM scene](../../../packages/core/src/agent/scenes/im/) uses the common model loop. Keep model and tool support consistent for verified owners. Enforce member scope. Group chats exclude owner file skills. Personal memory retrieval requires a verified owner, a matching bot binding and the group owner memory setting. It does not authorize group reflections to write to private memory.
5. Track delivery separately from admission and execution. Check receipts before sending again.

[Web IM](../../../apps/web-host/src/modules/im/gateway/) defaults to disabled. Set `IM__RUNTIME_OWNER=node` to enable consumption or `disabled` to stop it. Check the database lock, Redis, bot settings and platform connection. [Desktop IM](../../../apps/desktop/src/main/im/) runs under the local host. Stop the original consumer before switching. Changing the consumer does not move user data.
