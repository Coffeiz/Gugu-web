# Agent loop

[Index](00-INDEX.md) · [简体中文](../03-AGENT-LOOP.md)

Follow one message to its reply, then see how paused work resumes.

## From a user message to a reply

One message can start a Run with several model rounds. Gugu passes tool results to the next round so the model can act on what it learned.

```mermaid
flowchart TD
  U([User sends a message]) --> A[Admit Run]
  A --> B[Load context]
  B --> C[Prepare next round]
  C --> D{Model response}
  D -->|Tool calls| E[Run tools]
  E --> F[Add results]
  F --> C
  D -->|Text| G[Evaluate reply]
  G -->|Continue| C
  G -->|Accept| H[Save final reply]
  H --> I([User sees reply])
```

For example, when asked to summarize a file, the model first requests a read. The next round receives the file contents and writes the summary. Both rounds belong to the same Run.

## Execution order

A Run tracks a task across model rounds, tool calls and interactions. One round may request several tools. Closing a stream or finishing one tool does not establish the final Run state.

1. The host admits the message, attachments, receipt and Run in a transaction. Retries using a client message ID must match the original input fingerprint within the same owner and session scope.
2. [Dispatch and recovery](../../../packages/core/src/agent/run/) establish execution ownership and validate durable checkpoints.
3. The [runner](../../../packages/core/src/agent/runner.ts) assembles authorized scene inputs, model binding, context and capabilities.
4. The [loop](../../../packages/core/src/agent/runner/loop.ts) consumes model events and dispatches tool calls. Results stay associated with their call IDs for the next round.
5. An interaction can suspend progress. Only an authorized, matching answer consumes a pending request. Reconnection restores the durable projection.
6. Finalization records the outcome. Host delivery and external side effects each need their own evidence.

For a stalled task, correlate admission, lease, last provider round, tool result and final state. See [recovery](10-RELIABILITY.md) before retrying writes.

## Waiting and resuming

For child execution and background waits, see [Subagents](13-SUBAGENT.md).

An approval request or a pending child task can pause execution. The host records the wait target so a worker can resume the same Run later.

```mermaid
flowchart TD
  A[Pending approval] --> B[Save checkpoint and wait]
  C[Pending child task] --> B
  B --> D[Receive wakeup]
  D --> E[Check lease and state]
  E -->|Ready| F[Resume saved phase]
  E -->|Still pending| G[Keep waiting]
  E -->|Already finished| H[Return recorded result]
```

Reconnecting the UI restores the [event stream](09-MESSAGE-PROTOCOL.md). A worker recovering from an interruption also checks the lease and checkpoint, then reconciles outstanding calls before continuing.

## Mapping the loop to code

[runner.ts](../../../packages/core/src/agent/runner.ts) prepares execution. [core.ts](../../../packages/core/src/agent/core.ts) exports the API. [createAgentRunner](../../../packages/core/src/agent/runner/loop.ts) implements the loop. The five phases below are checkpoint `phase` values. A `waiting` status retains its phase and wait target.

### Reading a checkpoint

| Phase | Work | First check after interruption |
| --- | --- | --- |
| `prepare` | At round zero, prepare the initial context. An early exit can complete or fail before any model request. | Check `earlyExitReason` and status before investigating provider connectivity. |
| `idle` | Incorporate available input, evaluate the budget and prepare the next round. | Look for a committed `round_start`. Proactive compaction and recovery from provider overflow have distinct reasons. |
| `provider` | Consume streamed text, usage and tool requests. | Check the cursor and sanitizer state against [recovery boundaries](../../../packages/core/src/agent/runner/provider-recovery.ts). Visible text can precede round completion. |
| `tools` | Track the plan, in-flight calls and results by ID. | Compare `callIndex`, `inflightCall`, `inflightCalls` and `toolResults`. Reconcile outstanding writes first. |
| `decision` | Evaluate inbox items, child results, goal completion and reply policy. | A round without calls may still continue after a goal reminder or a classifier retry. |

### Multiple calls in one round

[Plan partitioning](../../../packages/core/src/agent/runner/tool-plan.ts) validates IDs, retains isolated results, orders serial calls by request order and limits parallel work. The [executor](../../../packages/core/src/agent/runner/tool-execution.ts) can invoke `reconcileAfterUnknown` for uncertain outcomes. Match by call ID even when completions arrive out of order.

If a round reads a document and writes a note before a crash, verify the write ID, receipt and target record separately. A successful read only establishes access. Reconnect the event stream before deciding whether execution needs recovery.

### Waiting, cancellation and recovery

- Validate a persisted response against its pending interaction. Reopening the UI grants no approval.
- A child wait checks `subagentWaitChildId` and its deadline. Inbox waits check `agentInboxWaiting`, available messages and pending children. Neither requires synthetic user input.
- Commits require the lease and expected version. A rejected commit stops the stale executor. Cancellation leaves completed external writes intact. See [reliability](10-RELIABILITY.md).

## Following a handoff

[`session_send`](05-TOOLS-AND-SKILLS.md#cross-session-tools) connects two sessions. Follow the source tool call to its delivery receipt, then track the target Run separately. It may still be queued or waiting for input after the source Run finishes. Its eventual reply belongs to the target history.

## Source guide

Follow loop branches into execution. After a restart, begin with reconstruction.

[`runner/loop.ts`](../../../packages/core/src/agent/runner/loop.ts) → [`runner/tool-execution.ts`](../../../packages/core/src/agent/runner/tool-execution.ts) → [`run/reconstruct.ts`](../../../packages/core/src/agent/run/reconstruct.ts)
