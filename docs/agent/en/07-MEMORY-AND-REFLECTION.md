# Memory and reflection

[Index](00-INDEX.md) · [简体中文](../07-MEMORY-AND-REFLECTION.md)

Session history and summaries support conversation continuity. [Memory](../../../packages/core/src/agent/memory/) stores scoped long-term information. [Knowledge](../../../packages/core/src/agent/knowledge/) holds source documents. [Retrieval](06-RAG-AND-KNOWLEDGE.md) selects evidence for a request.

The host selects records by scope and progress. The [reflection scene](../../../packages/core/src/agent/scenes/reflection/) and `memory/reflection.ts` assemble model input and process responses. Hosts coordinate persistence, progress and retries. Inspect [Web memory](../../../apps/web-host/src/modules/agent/memory/) and [IM jobs](../../../apps/web-host/src/modules/im/gateway/memory/) or the active Desktop account and SQLite store.

Keep owner conversations, group context and member information separate. Distinguish prepared output, committed changes, cursor updates and later retrieval. Verify revocation, deletion, concurrent tasks and uncertain commits. Clearing history and forgetting a memory are separate actions. See [commands](COMMANDS.md).
