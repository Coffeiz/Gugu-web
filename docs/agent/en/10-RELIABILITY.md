# Reliability

[Index](00-INDEX.md) · [简体中文](../10-RELIABILITY.md)

Identify the last durable step before retrying.

| Symptom | Evidence |
| --- | --- |
| Connection lost after sending | Client message ID, admission receipt and registered Run. |
| Task waiting | Dispatch, current lease, session state and pending interactions. |
| Model failure | Provider code, retry history, context budget and partial output. |
| Interrupted tool | Call ID, checkpoint, receipt and target state. Verify uncertain writes before retrying. |
| Missing IM reply | Inbound receipt, Run outcome, delivery cursor and channel response. |

[Run lifecycle](../../../packages/core/src/agent/run/) coordinates dispatch, cancellation, checkpoints, reconstruction and finalization. A stale execution lease cannot commit new results. Recovery must match the owner, session, Run and durable state. Check outstanding work and references before deletion.

Test duplicate admission, lease changes, cancellation races, uncertain commits, restart and platform redelivery in isolation. Assert business results, call counts, history, authorization and safe errors. See [testing](../../testing/README.md) and [LoopScope](11-LOOPSCOPE.md).
