# Gugu Agent overview

[Index](00-INDEX.md) · [简体中文](../01-OVERVIEW.md)

Web, Desktop, linked IM accounts and scheduled triggers can start a Run. The host authenticates the caller, resolves the session and workspace, and supplies the models, data and tools authorized for this Run to the [shared runtime](../../../packages/core/src/agent/README.md).

## From message to workspace result

```mermaid
flowchart TD
  A[User request] --> B[Resolve account and workspace]
  B --> C[Prepare evidence and tools]
  C --> D{More actions needed?}
  D -->|Yes| E[Check access and execute]
  E --> F[Return results to model]
  F --> D
  D -->|No| G[Reply with references]
```

Open the referenced record to verify the outcome. For a note request, check that the note exists and contains the requested material.

## Following a request

For a request to summarize project progress in a note, the host first records the message and Run. Admission receipts distinguish retries of the same client message. Core assembles context and publishes the available tools. The model can then query projects and request a note write. The executor checks arguments, permissions and required confirmations. An interaction can pause the Run. The host persists events and delivers the result to a client or IM channel.

Start with [architecture](02-ARCHITECTURE.md) for host differences, [discovery](05-TOOLS-AND-SKILLS.md) for missing tools, [interactions](09-MESSAGE-PROTOCOL.md) for pending questions and [recovery](10-RELIABILITY.md) for interrupted work. See the [Web Host](../../../apps/web-host/README.md) and [Desktop](../../../apps/desktop/README.md) guides for setup.

## Workspace, model and memory

The host determines which files and operations are available. The model proposes tool calls. Changing models in the same workspace preserves stored history and memory. Permissions, retrieval and the model budget determine what enters each request. See [context](04-CONTEXT-ENGINEERING.md) and [memory](07-MEMORY-AND-REFLECTION.md).

## Working across conversations

| Goal | Mechanism | Result |
| --- | --- | --- |
| Locate an earlier statement | Find a session with `session_list` and read around an anchor with `session_read`. | Visible messages return to the caller without starting a target Run. |
| Hand off work | `session_send` delivers a message with source metadata. | The caller gets a receipt while the target processes the task independently. |
| Delegate research | The [subagent service](../../../packages/core/src/agent/subagent/service.ts) manages a child session. | The parent receives results through its [inbox](../../../packages/core/src/agent/subagent/inbox.ts). |

Check the role’s tools, supplied materials and authorized references separately. Each child maintains its own history. See [subagent architecture](13-SUBAGENT.md).

## Source guide

Trace the request to its available capabilities. For delegated work, follow child creation.

[`runtime.ts`](../../../packages/core/src/agent/runtime.ts) → [`chat-service.ts`](../../../packages/core/src/agent/chat-service.ts) → [`subagent/service.ts`](../../../packages/core/src/agent/subagent/service.ts)
