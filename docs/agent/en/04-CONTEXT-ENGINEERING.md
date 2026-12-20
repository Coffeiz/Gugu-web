# Context assembly and compaction

[Index](00-INDEX.md) · [简体中文](../04-CONTEXT-ENGINEERING.md)

[Core context](../../../packages/core/src/agent/context/) compiles trusted host inputs. For missing information, check the available sources, selected fragments and actual provider request separately.

## Request assembly and compaction

```mermaid
flowchart TD
  A["Authorized sources"] --> B["Fragment plan"] --> C["Context budget"] --> D["Provider request"]
  E["History and tool pairs"] --> C["Context budget"]
  C["Context budget"] --> F["Usage threshold"] --> H["Rebuild"]
  D["Provider request"] --> G["Overflow recovery"] --> H["Rebuild"]
  H["Rebuild"] --> C["Context budget"]
```

The [compaction runtime](../../../packages/core/src/agent/context/compaction-runtime.ts) initializes summarization on demand. Inspect `usage_threshold` during idle preparation or `provider_overflow` and retry state after a rejected request. Check `applied` on both paths before assuming history changed.

Test two consecutive compactions with an old result, a recent call pair and new input. Compare the summary, retained messages and outgoing request. Expect one copy of the new input and matching calls for retained results. Check durable receipts separately when resuming interactions.

## Building the request

- `prepare.ts` and the scene resolve session scope, model capabilities, workspace and authorized inputs. Workspace instructions apply to relevant tasks within existing permissions.
- `fragment-plan.ts`, `fragments.ts`, `history/` and `messages/` organize system rules, context, history, paired tool calls and results, the current message and attachments. Tool visibility and loaded skill state depend on the Run.
- `assemble.ts` and `builder.ts` compile the input. Provider adapters translate it to the wire format.

## When proactive compaction triggers

The [budget check](../../../packages/core/src/agent/context/budget.ts) compares valid `contextInput` U with window W. It triggers at `U ≥ 0.85 × W`. Unknown usage does not trigger this check. Recovery from provider overflow follows a separate path.

The [assembler](../../../packages/core/src/agent/context/assemble.ts) also checks the last recorded failure. Growth of less than 8,000 tokens since that point yields `retry_deferred`, avoiding a summary request on every round.

For a 100,000-token window, 84,999 is below threshold and 85,000 qualifies. If compaction fails at 85,000 and the marker remains, 92,999 is still deferred and 93,000 passes both checks. Inspect `applied` to determine whether history actually changed.

## Compaction and caching

Budget decisions depend on the model window and content size, including tools, long results, media and history. A tool count alone cannot predict compaction. Inspect `budget.ts`, `compaction.ts` and `compaction-runtime.ts`, then the summary and retained history in `run/history-compaction.ts`. Check for duplicated input, orphan tool results and pending interactions. `/compact` also requests compaction.

Compare the first changed input in [LoopScope](11-LOOPSCOPE.md) with the same model and configuration. Check system fragments, tool order, media blocks and history boundaries. Report provider usage only when returned. Keep development traces private.

## Choosing the retrieval query

[`currentRunQuery`](../../../packages/core/src/agent/context/assemble.ts) honors an explicit query, including an empty string. Otherwise a batch contributes its nonempty messages in order, preserving distinct messages with identical text without appending the single-message input again. Forwarded content is marked as task material from another session. Do not attribute it to the user’s preferences.

## Source guide

Inspect request inputs before checking budget and summarization.

[`context/assemble.ts`](../../../packages/core/src/agent/context/assemble.ts) → [`context/budget.ts`](../../../packages/core/src/agent/context/budget.ts) → [`context/compaction-runtime.ts`](../../../packages/core/src/agent/context/compaction-runtime.ts)
