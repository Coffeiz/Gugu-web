# Agent loop

[Index](00-INDEX.md) · [简体中文](../03-AGENT-LOOP.md)

A Run tracks a task across model rounds, tool calls and interactions. One round may request several tools. Closing a stream or finishing one tool does not establish the final Run state.

1. The host admits the message, attachments, receipt and Run in a transaction. Retries using a client message ID must match the original input fingerprint within the same owner and session scope.
2. [Dispatch and recovery](../../../packages/core/src/agent/run/) establish execution ownership and validate durable checkpoints.
3. The [runner](../../../packages/core/src/agent/runner.ts) assembles authorized scene inputs, model binding, context and capabilities.
4. The [loop](../../../packages/core/src/agent/core.ts) consumes model events and dispatches tool calls. Results stay associated with their call IDs for the next round.
5. An interaction can suspend progress. Only an authorized, matching answer consumes a pending request. Reconnection restores the durable projection.
6. Finalization records the outcome. Host delivery and external side effects each need their own evidence.

For a stalled task, correlate admission, lease, last provider round, tool result and final state. See [recovery](10-RELIABILITY.md) before retrying writes.
