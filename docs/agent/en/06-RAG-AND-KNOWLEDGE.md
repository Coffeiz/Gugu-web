# Retrieval and knowledge

[Index](00-INDEX.md) · [简体中文](../06-RAG-AND-KNOWLEDGE.md)

The [shared TypeScript retrieval layer](../../../packages/core/src/agent/rag/README.md) projects authorized records, recalls candidates, fuses and ranks them, then fits selected evidence into the context budget. Hosts provide trusted identity, storage, source readers and optional vector capabilities.

Projects, calendar events, notes, scheduled tasks and canvases preserve owner and live-object constraints. Conversations preserve roles, history boundaries and group scope. Knowledge and memory use authorized file sources and scope checks. Ordinary files still require file-tool authorization.

Source records remain authoritative. Persistent projections and in-process caches can be rebuilt. To debug missing results, check the source, scope, projection revision, filters and final context budget. Verify edits, deletion and revoked access. See [knowledge storage](../../../packages/core/src/agent/knowledge/) and [memory](07-MEMORY-AND-REFLECTION.md).
