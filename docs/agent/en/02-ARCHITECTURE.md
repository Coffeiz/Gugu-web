# Agent architecture

[Index](00-INDEX.md) · [简体中文](../02-ARCHITECTURE.md)

For a message sent from Web or Desktop, the host validates identity and stores data. Core coordinates model and tool calls. Follow this boundary when host behavior differs.

## Sessions and runs

A Session owns messages, pins, and a pending queue. Each Run can span multiple turns and user interactions. Reconnecting to its event stream preserves session identity. Context compaction leaves persisted history available.

In GuguChat, [useChatSession](../../../apps/ui/src/shared/components/common/gugu-chat/sessions/useChatSession.ts) coordinates the active session, [useChatSessions](../../../apps/ui/src/shared/components/common/gugu-chat/sessions/useChatSessions.ts) manages the list and switching, and [run](../../../apps/ui/src/shared/components/common/gugu-chat/run/useChatStream.ts) handles streaming and recovery. Presentation and actions live in [messages](../../../apps/ui/src/shared/components/common/gugu-chat/messages/).

Core separates [session directory and delivery](../../../packages/core/src/agent/tools/sessions/directory.ts) from [cross-session search](../../../packages/core/src/agent/tools/sessions/index.ts). IM Conversation identifies an external chat that maps to a Session. Migration 0080 renames the session tables and maps `agent_messages.message_seq` to `messageSeq`. Use `session_list`, `session_search`, `session_read` and `session_send`. Retrieval source types and export formats remain stable.

## Request boundaries

```mermaid
flowchart TD
  W[Browser] --> H[Web Host]
  D[Desktop renderer] --> E[Electron main and local host]
  G[IM adapters] --> H
  G --> E
  H --> R[Core chat service and runtime]
  E --> R
  R --> S[Scene and context preparation]
  S --> L[Canonical runner]
  L --> P[Provider adapter]
  L --> T[Authorized tool ports]
  L --> C[Checkpoint and event store]
  C --> A[Web PostgreSQL]
  C --> B[Desktop SQLite]
```

Each host supplies one store. Web queue notifications and desktop scans schedule work. Client subscriptions track display progress separately. Locate a checkpoint by account, session and Run, then compare committed sequence numbers with the client cursor.

Both hosts use [Core](../../../packages/core/src/agent/). `runtime.ts` composes dependencies, `chat-service.ts` orchestrates chat, `runner.ts` prepares execution and `runner/loop.ts` advances model rounds. `run/` owns lifecycle, events, leases, checkpoints and recovery.

| Boundary | Responsibility |
| --- | --- |
| [Web Host](../../../apps/web-host/src/) | Fastify, authentication, PostgreSQL transactions, Redis coordination, process lifecycle and delivery. |
| [Desktop](../../../apps/desktop/src/main/) | Electron main process and local Core host, trusted account selection, SQLite, native files and OS permissions. |
| [Gateway](../../../packages/gateway/) | Platform transport and message adaptation. The host binds identity before the [IM scene](../../../packages/core/src/agent/scenes/) runs. |
| [UI](../../../apps/ui/) | Shared views consume host results through the appropriate transport. |

Keep common invariants, validation and lifecycle rules in Core. Inject storage, credentials and platform I/O through host ports. A [scene](../../../packages/core/src/agent/scenes/README.md) can narrow access. Model text and client-supplied IDs cannot grant access. Use the [migration contract](../../../packages/database/README.md) for cross-host changes. Observation is optional and cannot block delivery.

## Cross-session transaction boundaries

[Shared tools](../../../packages/core/src/agent/tools/sessions/directory.ts) validate input. The [reader](../../../packages/core/src/agent/sessions/session-tools.ts) scopes access by owner. [Web Host](../../../apps/web-host/src/modules/agent/tools/session-delivery.ts) writes the message, registers and queues the Run, and records the receipt in one transaction before notifying listeners. Desktop [persists delivery](../../../apps/desktop/src/main/modules/agent/sessions/session-delivery.ts) first. Its [scheduler](../../../apps/desktop/src/main/modules/agent/run/session-runs.ts) checks that the target is idle before starting a Run. Inspect the receipt and target Run before retrying.

## Example: a shared project with an inaccessible file

Check project ownership and the current account, then resolve the workspace on each host. Desktop reads authorized local folders. Web Host reads directories available to the instance. A synced project record can still point to files missing on the server. Verify existence on the target host before checking grants and tool ports. A client path cannot grant server access.

## Source guide

Check the chat use case and the ports supplied by the host.

[`chat-service.ts`](../../../packages/core/src/agent/chat-service.ts) → [`runtime.ts`](../../../packages/core/src/agent/runtime.ts) → [`run/tool-ports.ts`](../../../packages/core/src/agent/run/tool-ports.ts)

## Host lifecycle

Both hosts keep run adapters under `modules/agent/run`. Web workers acknowledge a durable lease before requesting maintenance. Desktop uses the active account and waits for in-flight jobs on shutdown. An interaction resumes from its bound receipt. IM, scheduled deliveries and child agents keep their own receipt and recovery paths.

[History maintenance](../../../packages/core/src/agent/sessions/retention.ts) checks the owner, source, pending messages and summary coverage inside the transaction. A failed maintenance pass leaves the committed answer intact. Periodic sweeps apply the same rules. [Shared retrieval sources](../../../packages/core/src/agent/rag/host-sources.ts) cover relational data. Hosts supply storage for memory and knowledge.
