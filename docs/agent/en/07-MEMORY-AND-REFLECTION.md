# Memory and reflection

[Index](00-INDEX.md) · [简体中文](../07-MEMORY-AND-REFLECTION.md)

Session history and summaries support conversation continuity. [Memory](../../../packages/core/src/agent/memory/) stores scoped long-term information. [Knowledge](../../../packages/core/src/agent/knowledge/) holds source documents. [Retrieval](06-RAG-AND-KNOWLEDGE.md) selects evidence for a request.

## Explicit writes and reflection

```mermaid
flowchart TD
  A["Explicit request"] --> B["remember"] --> C["Scope and target checks"] --> D["Memory records"]
  E["Eligible history"] --> F["Reflection scene"] --> G["Validate and apply edits"] --> D["Memory records"]
  D["Memory records"] --> H["Later retrieval"]
```

[Memory tools](../../../packages/core/src/agent/tools/memory/index.ts) expose arguments by identity. A verified owner saving group rules defaults to the current group’s `profile`. Use `private_memory` for explicit personal requests. Only personal memory supports `pattern`. Omit `scope` in main sessions and owner DMs.

[Edit rules](../../../packages/core/src/agent/memory/remember.ts) match, add or remove records. Check the destination and change counts before inspecting subsequent queries. The search scope `all_my_groups` cannot be used for bulk writes.

## Reflection and scope

The host selects records by scope and progress. The [reflection scene](../../../packages/core/src/agent/scenes/reflection/) and `memory/reflection.ts` assemble model input and process responses. Hosts coordinate persistence, progress and retries. Inspect [Web memory](../../../apps/web-host/src/modules/agent/memory/) and [IM jobs](../../../apps/web-host/src/modules/im/gateway/memory/) or the active Desktop account and SQLite store.

Keep owner conversations, group context and member information separate. Distinguish prepared output, committed changes, cursor updates and later retrieval. Verify revocation, deletion, concurrent tasks and uncertain commits. Clearing history and forgetting a memory are separate actions. See [commands](COMMANDS.md).

## Local storage and optional sync

Desktop stores profiles, patterns, daily notes and summaries in [memory files](../../../packages/core/src/agent/memory/desktop-files.ts). The account’s SQLite database holds sessions and retrieval data. Changing the model leaves these records in place. Switching accounts changes the storage scope.

[Memory sync](../../../apps/desktop/src/main/modules/auth/memory-sync.ts) is separate from project sync and off by default. It covers personal memory, conversation history and summaries. Turning it off stops future exchanges. Remote models can still receive selected excerpts as part of inference. See the [privacy policy](../../legal/en/privacy.md).

## Snapshots and idle deadlines

**Reflection schedules memory extraction. Session snapshots control when stable context is loaded again.** Their clocks are independent. Expiry deletes neither chat history nor long-term memory.

| Object | Default | At the boundary |
| --- | --- | --- |
| [Session context](../../../packages/core/src/agent/context/prepare.ts) | Sliding 30 minutes | Rebuild on the next preparation. A hit extends the deadline. Equality with the deadline already counts as expired. |
| [Private reflection](../../../packages/core/src/agent/memory/reflection/window.ts) | 180 seconds idle | Pending turns become eligible. Claiming, extraction and commit still take time. |
| [Web Host group reflection](../../../apps/web-host/src/modules/im/gateway/memory/triggers.ts) | 180 seconds idle after participation, plus a passive counter | 50 eligible passive group messages can trigger a window. This count does not apply to ordinary private chats. |
| [Retrieval memory cache](../../../packages/core/src/agent/rag/memory-loader.ts) | Sliding 30 minutes in process, up to 256 entries | Hits renew entries. Expired entries reload on access. Scope revisions and tombstones change the key before expiry. |

### Reusing session context

Snapshots hold the system prompt, session information, context fragments, time zone, IM data, memory summary hash and history baseline. Check ownership, format version, deadline and any supplied locale, access scope hash and workspace binding. A hit sets expiry to now plus TTL. A business revision increase alone does not force a rebuild. Explicit invalidation advances `contextEpoch` and sets expiry to now.

A saved preference can coexist with an older fixed prefix. Check the stored memory revision, dynamic retrieval and snapshot hit separately. Local reuse does not guarantee a provider cache hit.

### Freezing evidence and committing changes

```mermaid
flowchart TD
  A[Eligible completed turn] --> B[Record pending range]
  B -->|Idle deadline| C[Freeze evidence]
  B -->|Compaction| D[Claim covered prefix]
  D --> C
  C --> E[Read memory and version]
  E --> F[Extract proposed edits]
  F --> G{Version still current?}
  G -->|Yes| H[Commit and advance progress]
  G -->|No| I[Reject stale edits and recheck]
```

1. **Filter turns.** The shared rule skips trivial acknowledgments such as “OK” without tool use. A turn using tools passes this filter even with a short message.
2. **Freeze the range.** The [Web ledger](../../../apps/web-host/src/modules/agent/memory/reflection/intervals.ts) distinguishes `observed_through` from `completed_through`. An existing `frozen` batch takes priority. New arrivals remain in `pending`. Compaction can claim only a contiguous prefix of fully covered turns. A summary alone does not apply memory edits.
3. **Verify the write version.** The [Web writer](../../../apps/web-host/src/modules/agent/memory/reflection/write.ts) recomputes the version and returns `stale` on conflict. [Desktop reflection](../../../apps/desktop/src/main/modules/agent/memory/reflection.ts) rereads the revision at commit. Old model output cannot directly overwrite a newer preference.

### Worked timeline

Assume eligible private turns finish at 10:00 and 10:02. The second also hits the session snapshot. No further input, compaction or explicit invalidation occurs.

- At 10:05 the idle window reaches 180 seconds. Extraction may still be pending.
- At 10:32 the snapshot expires. A request then rebuilds it. An extra hit at 10:20 would instead extend expiry to 10:50.
- For queued turns A, B and C, if compaction fully covers only A and C, claim A alone. Skipping B would advance progress past unprocessed evidence.

## When memory entries merge

[Explicit memory edits](../../../packages/core/src/agent/memory/remember.ts) apply removals in the selected scope before looking for the first similar entry.

1. Lowercase and retain only letters and digits. Empty strings never match. Equal normalized strings match immediately.
2. A shorter string of at least six characters matches if it occurs inside the longer one.
3. Otherwise form sets A and B of adjacent character pairs. Match when `intersection size / union size ≥ 0.70`.

For example, “send weekly report” matches “send weekly report on Friday” by containment. Keep the longer wording and update profile type and timestamp. Observed patterns start at 0.9 and inferred patterns at 0.6. Each match adds 0.1 up to 0.97. Retrieval confidence is computed independently.

`/forget` requires at least two normalized characters and also accepts a direct substring of an existing record. A short keyword may match multiple records.

## Source guide

Distinguish explicit edits, reflection and local file persistence.

[`memory/remember.ts`](../../../packages/core/src/agent/memory/remember.ts) → [`memory/reflection.ts`](../../../packages/core/src/agent/memory/reflection.ts) → [`memory/desktop-files.ts`](../../../packages/core/src/agent/memory/desktop-files.ts)
