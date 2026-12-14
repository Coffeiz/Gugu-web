# Message protocol

[Index](00-INDEX.md) · [简体中文](../09-MESSAGE-PROTOCOL.md)

Admission receipts identify replay by owner, session scope and client message ID. A message may contain only attachments or references. Durable Run events record progress, model output, tools, interactions and final state. [Canonical history](../../../packages/core/src/agent/context/history/) preserves roles, order and tool pairing independently of collapsed UI rows.

[Chat SSE frames](../../../packages/core/src/agent/chat-sse.ts) carry a JSON object on a `data: ` line followed by a blank line. Preserve partial UTF-8 characters and lines across network chunks. On reconnect, reconcile persisted events, cursor and Run state. IM has separate platform delivery receipts.

[Interactions](../../../packages/core/src/agent/interactions/) distinguish questions, action confirmation, grants and credentials. Only eligible prompts accept direct text. Consume each answer once and restore the resulting state on reconnect. Never log secret answers.

Account-scoped `.chat_attachments/` storage is separate from personal files. Resolve references through authorized records. A snapshot cannot grant access to the original object. Check live references before cleanup.
