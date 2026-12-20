# Message protocol

[Index](00-INDEX.md) · [简体中文](../09-MESSAGE-PROTOCOL.md)

Admission receipts identify replay by owner, session scope and client message ID. A message may contain only attachments or references. Durable Run events record progress, model output, tools, interactions and final state. [Canonical history](../../../packages/core/src/agent/context/history/) preserves roles, order and tool pairing independently of collapsed UI rows.

## Reconnecting to a Run

```mermaid
sequenceDiagram
    participant UI as Client
    participant Stream as Event stream
    participant Store as Durable store
    UI->>Stream: Subscribe with Run identity and afterSequence
    Stream->>Store: Read events after cursor
    Store-->>Stream: Committed events
    loop Validate each item
        Stream-->>UI: Matching identity and consecutive sequence
    end
    Stream->>Store: Read latest state and sequence
    alt Store is ahead
        Stream->>Store: Read again
    else Waiting or terminal
        Stream-->>UI: End subscription
    else Running
        Stream->>Stream: Wait for notification or poll
    end
```

The [event stream](../../../packages/core/src/agent/run/event-stream.ts) requires the same Run identity and a sequence increment of exactly one. After 41, never skip 42 to apply 43. A `final` event returns immediately, bypassing the state check above. Startup failures and blocked reconstruction have separate status projections.

Keep the cursor with its Run across session switches. Replay restores display state and must never execute a tool again. Preserve pending interactions at `waiting` and resume observation after an accepted answer.

## Transport and interactions

[Chat SSE frames](../../../packages/core/src/agent/chat-sse.ts) carry a JSON object on a `data: ` line followed by a blank line. Preserve partial UTF-8 characters and lines across network chunks. On reconnect, reconcile persisted events, cursor and Run state. IM has separate platform delivery receipts.

[Interactions](../../../packages/core/src/agent/interactions/) distinguish questions, action confirmation, grants and credentials. Only eligible prompts accept direct text. Consume each answer once and restore the resulting state on reconnect. Never log secret answers.

Account-scoped `.chat_attachments/` storage is separate from personal files. Resolve references through authorized records. A snapshot cannot grant access to the original object. Check live references before cleanup.

## Sender and model role

A cross-session message uses `role=user` as model input and `origin=agent` for attribution. The `agent-message` block in `content_json` carries `from_session_id`, `from_session_title`, `from_source`, `from_message_id` and `sent_at`. A separate text block holds the message. Preserve attribution and the link to the source session on replay. The role alone cannot identify the human sender.

## Source guide

Compare framing, committed sequence numbers and display projections.

[`chat-sse.ts`](../../../packages/core/src/agent/chat-sse.ts) → [`run/event-stream.ts`](../../../packages/core/src/agent/run/event-stream.ts) → [`run/event-projection.ts`](../../../packages/core/src/agent/run/event-projection.ts)
