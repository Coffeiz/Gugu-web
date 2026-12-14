# Context assembly and compaction

[Index](00-INDEX.md) · [简体中文](../04-CONTEXT-ENGINEERING.md)

[Core context](../../../packages/core/src/agent/context/) compiles trusted host inputs. For missing information, check the available sources, selected fragments and actual provider request separately.

- `prepare.ts` and the scene resolve session scope, model capabilities, workspace and authorized inputs. Workspace instructions apply to relevant tasks within existing permissions.
- `fragment-plan.ts`, `fragments.ts`, `history/` and `messages/` organize system rules, context, history, paired tool calls and results, the current message and attachments. Tool visibility and loaded skill state depend on the Run.
- `assemble.ts` and `builder.ts` compile the input. Provider adapters translate it to the wire format.

## Compaction and caching

Budget decisions depend on the model window and content size, including tools, long results, media and history. A tool count alone cannot predict compaction. Inspect `budget.ts`, `compaction.ts` and `compaction-runtime.ts`, then the summary and retained history in `run/history-compaction.ts`. Check for duplicated input, orphan tool results and pending interactions. `/compact` also requests compaction.

Compare the first changed input in [LoopScope](11-LOOPSCOPE.md) with the same model and configuration. Check system fragments, tool order, media blocks and history boundaries. Report provider usage only when returned. Keep development traces private.
