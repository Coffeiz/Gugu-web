# Subagent execution

[简体中文](../13-SUBAGENT.md) · [Agent guide](00-INDEX.md) · [Run lifecycle](03-AGENT-LOOP.md)

When a user asks for a comparison of two documents, the main agent can delegate evidence gathering to Searcher while it works on the delivery requirements. A queued receipt confirms registration. The main agent uses the report to distinguish verified findings from open questions.

```mermaid
flowchart TB
  U[User requests a document comparison] --> P[Main agent scopes the task]
  P --> C[Core checks role and references]
  C --> D[Persist assignment and child binding]
  D --> H[Host schedules the child Run]
  H --> S[Searcher reviews authorized sources]
  S --> I[Deliver outcome to parent inbox]
  I --> R[Main agent summarizes and replies]
```

## Choosing a conversation

Use [cross-session tools](05-TOOLS-AND-SKILLS.md#cross-session-tools) to hand text to an existing ordinary conversation. Delegate independent research with `agent_message` and action `spawn`. Reuse a report or send a follow-up to the same child for related work.

A child belongs to one owner and parent session. Its eight-character lowercase hexadecimal `childId` identifies the conversation within that scope. Each execution has a separate Run ID. The mapping in `agent_subagent_conversations` points to the current execution. A child ID cannot replace a session ID in `session_read` or `session_send`.

## Permissions and isolation

| Boundary | Main agent | Searcher |
| --- | --- | --- |
| Identity | Host supplies owner and session | Only `builtin:main` can delegate to `builtin:searcher` |
| Context | Selects task and authorized references | Inherits the model binding, keeps separate history and checkpoints |
| Tools | Limited by scene and permissions | Global search, web search and HTTP retrieval preset, with host-authorized additions |
| Communication | Spawn, send, inspect, wait and cancel | Can message its parent, cannot delegate recursively |

Web, Desktop and authorized IM owner direct chats support delegation. Group chats and non-owner IM direct chats cannot dispatch children. File access requires verifiable references. Web Host IM attachments are unavailable as Searcher file references. Host approval rules still apply where shell access is available.

## Dispatch and recovery

Core persists the delivery, child binding and encrypted launch material before acknowledging the request. The parent Run and tool call ID identify retries. Web Host uses Redis notifications and persistent scans. Desktop scans SQLite admissions. Recovery uses the original execution ID, lease and checkpoint.

```mermaid
sequenceDiagram
  participant P as Main agent
  participant C as Core
  participant H as Host scheduler
  participant S as Child
  P->>C: Delegate with authorized references
  C-->>P: Return childId and queued status
  H->>S: Claim registered execution
  P->>C: Wait for childId
  alt Child finishes
    S->>C: Commit outcome and report
    C-->>P: Deliver after resume or wake
  else Deadline reached
    C-->>P: Timeout while child continues
  end
```

| Operation | Result |
| --- | --- |
| `agent_message` | Spawn with up to 32 resource references. Send to append instructions or continue a finished conversation in a new execution. |
| `agent_inspect` | List children or inspect one round or the last 1–5 rounds without consuming reports. |
| `agent_wait` | Wait for status. The runtime delivers report text through the session inbox. |
| `agent_cancel` | Request cancellation while preserving history. Parent cancellation may cascade. |

## Waiting and resuming

```mermaid
flowchart TB
  A[Main agent waits] --> B{Queued or running?}
  B -->|No| C[Read existing outcome]
  B -->|Yes| D{Background waits enabled?}
  D -->|No| E[Checkpoint and pause]
  D -->|Yes| F[Finish Run and register wait]
  E --> G[Resume on completion or timeout]
  F --> H[Claim and enqueue wake on completion or timeout]
```

Desktop enables background waits for `desktopChat && !imSession`. Web Host enables them through its delegation integration. Registration commits with the parent terminal state. Claiming commits with wake scheduling. Replay preserves the original deadline.

Lookup first checks the current parent Run. Waiting across Runs requires the same parent session and an original launch with `allowBackgroundReport`. The host's background wait capability is checked separately.

An optional integer `timeout` accepts 1–600 seconds. Omitting it sets no wait deadline. If the child is still running after a 30-second wait, a timeout leaves it running. Avoid dispatching a duplicate. A terminal child at background claim time resolves the wait as finished. Check the actual outcome for `completed`, `partial`, `failed` or `cancelled`. For denied requests check the role and references. For lost receipts inspect the original execution.

## Inbox and retention

The runtime scopes unread reports and progress messages by owner and session. The originating Run anchors authorization and decryption. Follow-up instructions target the child execution. Saving a checkpoint that incorporates results marks them consumed in the same transaction.

Both hosts rank children within each owner and parent session by current delivery update time, then child ID, both descending. The newest 20 are protected. Rank 21 becomes eligible only if idle and free of outstanding executions, nested children, waits, unconsumed reports and unread messages. More than 20 can remain. A sweep removes at most 100 eligible conversations and associated deliveries and messages. This policy has no fixed age threshold.

## Presentation and IM delivery

The app shows delegation activity and separate reports. IM delivers the main agent's text and filters internal child tool details. QQ streaming preserves tool boundaries so earlier progress can reach the user. Desktop observes internal waits until a terminal outcome, user interaction or disconnection.

## Source guide

- [Tools and input limits](../../../packages/core/src/agent/tools/subagent/index.ts)
- [Role preset](../../../packages/core/src/agent/subagent/searcher/definition.ts)
- [Delegation and follow-ups](../../../packages/core/src/agent/subagent/service.ts)
- [Delivery and wait targets](../../../packages/core/src/agent/subagent/delivery-store.ts)
- [Run loop](../../../packages/core/src/agent/runner/loop.ts)
- [Background waits](../../../packages/core/src/agent/subagent/background-wait.ts)
- [Retention checks](../../../packages/core/src/agent/subagent/retention.ts)
- [Web Host integration](../../../apps/web-host/src/startup/agent.ts)
- [Desktop scheduling](../../../apps/desktop/src/main/agent/runtime/subagent-runtime.ts)
