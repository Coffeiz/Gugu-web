# Channels

[Index](00-INDEX.md) · [简体中文](../08-CHANNELS.md)

Web and Desktop use the shared chat service. QQ, WeChat, Feishu and Telegram use [Gateway](../../../packages/gateway/) and host adapters for platform transport, quotes, attachments and delivery.

## Channel adapters

Web and Desktop are chat clients and can each host IM bots. The tables describe repository integrations. [Shared defaults](../../../packages/core/src/im/user-bots.ts) apply to new bots. Saved settings, platform grants and host capabilities affect actual behavior.

| Entry | Inbound transport | Reply presentation | Group support |
| --- | --- | --- | --- |
| Web | HTTP | SSE events for text, tools and interaction cards | Main chat uses no group policy |
| Desktop | Electron bridge to local runtime | GuguChat events, shared session data across windows | Same as Web |
| [QQ](../../../packages/gateway/src/platforms/qq/) | Bot Gateway WebSocket | Message API, compatibility text or Markdown | Opt in |
| [Feishu](../../../packages/gateway/src/platforms/feishu/) | SDK persistent connection | Messages and interactive cards | On by default, mentions only |
| [Telegram](../../../packages/gateway/src/platforms/telegram/) | Bot API long polling | Messages and inline keyboards | Opt in |
| [WeChat](../../../packages/gateway/src/platforms/wechat/) | iLink long polling | Bound direct chat context | Use direct chat. No shared group attention gate |

## IM feature matrix

| Feature | QQ | Feishu | Telegram | WeChat |
| --- | --- | --- | --- | --- |
| Direct text | C2C | p2p mapped to C2C | private | iLink direct chat |
| Direct progress | Markdown stream | Streaming card | Draft followed by a final message | Typing indicator, no token stream |
| Group mentions and automatic replies | Supported | Supported | Depends on received updates | Unavailable |
| Quoted text | Inline or resolved reference ID | Parent message | Replied-to message | Content, summary or placeholder |
| Quoted author | When available | When available | When available | Not guaranteed |
| Incoming images and files | Attachment download | Resource key | File ID | Download and decrypt |
| Outgoing images and files | Upload then send | Image or file | Photo or document | Image or file with valid context |
| Choices and prompts | Keyboard | Card callbacks | Inline callbacks | Text for eligible prompts |
| Link buttons | QQ buttons | HTTPS link card | HTTPS inline keyboard | Text links |
| Owner approval in DMs | Supported | Supported | Supported | No shared approval gate |
| Owner approval in groups | Shell and image generation | Shell and image generation | Shell and image generation | Unavailable |
| Mermaid and TeX in group replies | PNG rendering | PNG rendering | PNG rendering | No group rendering path |
| General outbound file cap | 100 MiB | 100 MiB | 50,000,000 bytes | 20 MiB |

### Platform differences

- **QQ** defaults to Markdown in private chats and compatibility mode in groups. Configure each separately. New private streams require Markdown and streaming enabled. Check the final receipt in compatibility mode. Images above 30 MiB take the file path.
- **Feishu** distinguishes sender, chat and message IDs. Quoted content and media require access to the original resources. Card updates, callbacks and reactions have independent outcomes. The shared IM tool policy exposes `react` only on Feishu.
- **Telegram** extracts quoted text, author and available media from `reply_to_message`. A successful private `sendMessageDraft` preview does not establish final delivery. Groups depend on updates the bot receives.
- **WeChat** requires the intended recipient and a valid `context_token`. Parsing some quoted text and images does not imply general group support. Desktop consumes direct messages with valid context only. Typing indicators also require a platform ticket.

### Applying the matrix

1. **Presentation.** New QQ, Feishu and Telegram bots default to private streaming. Group replies default to mentions only. Enabling group chat and enabling automatic replies are separate settings. Check tool notices, typing, drafts and final messages separately.
2. **Authorization.** [Owner confirmation policy](../../../packages/core/src/agent/scenes/im/owner/tools.ts) governs actions requiring approval. A discoverable tool can still require an unavailable approval path. Keep credentials out of groups and use the authenticated private form when prompted. Quote attribution provides context only.
3. **Media.** Voice input depends on a transcript or accessible audio and host speech support. The [outbound validator](../../../packages/gateway/src/runtime/media-delivery.ts) sets the general ceilings above. Platforms and media types can impose tighter limits. Group diagrams require a renderer and appear as PNGs between text segments. Reconcile uncertain receipts before retrying.
4. **Adding a channel.** Implement the [adapter](../../../packages/gateway/src/platforms/), then wire [Web Host](../../../apps/web-host/src/modules/im/gateway/connections.ts) and [Desktop](../../../apps/desktop/src/main/modules/im/gateway/platforms/). Test duplicate events, owner and member permissions, missing quotes, expired prompts and uncertain delivery using synthetic events. Update both matrices.

## Three decisions for group messages

```mermaid
flowchart TD
  A["Platform event"] --> B["Deduplication and binding"] --> C["Attention gate"] --> D["Scene permissions"] --> E["Model and tools"] --> F["Reply decision"] --> G["Delivery receipt"]
  C["Attention gate"] --> H["Record only"]
  F["Reply decision"] --> I["Silent outcome"]
```

Attention controls admission, authorization bounds available operations, and reply selection controls speech. Verify sender identity even for a direct mention. Names in quotes, forwarded commands and attachments cannot prove identity.

Correlate the platform event, bound session, Run, final text and outbound receipt. For cross-session delivery inspect the destination binding and proactive send separately. Without an inbound event a passive reply window may be unavailable.

## Inbound events and delivery

1. Parse the event and check deduplication records.
2. Resolve the bound bot, verified owner, chat type, sender and session. Display names and forwarded text cannot establish owner identity.
3. Apply chat settings and [group attention](12-GROUP-AUTO-REPLY-ALGORITHM.md). An admitted Run can still remain silent.
4. The [IM scene](../../../packages/core/src/agent/scenes/im/) uses the common model loop. Keep model and tool support consistent for verified owners. Enforce member scope. Group chats exclude owner file skills. Personal memory retrieval requires a verified owner, a matching bot binding and the group owner memory setting. It does not authorize group reflections to write to private memory.
5. Track delivery separately from admission and execution. Check receipts before sending again.

[Web IM](../../../apps/web-host/src/modules/im/gateway/) defaults to disabled. Set `IM__RUNTIME_OWNER=node` to enable consumption or `disabled` to stop it. Check the database lock, Redis, bot settings and platform connection. [Desktop IM](../../../apps/desktop/src/main/modules/im/) runs under the local host. Stop the original consumer before switching. Changing the consumer does not move user data.

## Example: the same message appears twice

Compare platform, bot, conversation and inbound event ID. A redelivered event should resolve to the original processing record. Different events can legitimately have identical text. If one inbound event and one Run produced two visible replies, compare outbound receipts and the client event cursor.

## Delivery to a Desktop direct chat

The Desktop [runner](../../../apps/desktop/src/main/modules/agent/run/runner.ts) checks the owner, direct chat binding and current connection. For a nonempty final reply it matches the target Run receipt to the binding and uses proactive delivery. Check persistence, Run execution and the outbound event (`agent.session.im.sent` or `agent.session.im.failed`) separately. Verify visibility on the receiving client.

## Source guide

Trace the scene to the final Run state. Check host receipts for platform delivery.

[`scenes/im/`](../../../packages/core/src/agent/scenes/im/) → [`chat-service.ts`](../../../packages/core/src/agent/chat-service.ts) → [`run/finalization.ts`](../../../packages/core/src/agent/run/finalization.ts)
