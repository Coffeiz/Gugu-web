# Tools and skills

[Index](00-INDEX.md) · [简体中文](../05-TOOLS-AND-SKILLS.md)

[Domain tool groups](../../../packages/core/src/agent/tools/README.md) define schemas, effects and handlers. Hosts supply platform ports. Scenes apply trusted identity, configuration and session grants. [Capabilities](../../../packages/core/src/agent/capabilities/) projects the resulting definitions into model declarations and a searchable catalog.

## From declaration to receipt

```mermaid
flowchart TD
  A["Authorized definitions"] --> B["Catalog and schemas"] --> C["Model call"] --> D["Input validation"] --> E["Live authorization"] --> F["Execution and receipt"]
  E["Live authorization"] --> G["Pending approval"] --> H["Revalidate approval"] --> F["Execution and receipt"]
```

The chart shows accepted paths. Compare raw input, recorded adaptations and executed values. For example, when a numeric string becomes an integer `session_id`, target lookup and any summary must use the same canonical value. Stop on invalid input, revoked access or a changed target.

[Planning](../../../packages/core/src/agent/runner/tool-plan.ts) groups calls for serial or parallel work. [Projection](../../../packages/core/src/agent/runner/tool-projection.ts) controls persisted input and output. Model input, displayed summaries and business receipts serve different purposes. Verify side effects against business records.

## Discovery and dispatch

If `search_tools` rejects a name, inspect the Run catalog, grants, provider binding and host ports. Retrieve the full schema when required. Dispatch checks arguments, cancellation and execution ownership again. Check the registered authorization path. Confirmation-gated operations require a matching target and approval. For uncertain writes, look up the receipt before retrying.

## Scheduling calls in one round

The [registry](../../../packages/core/src/agent/tools/registry.ts) classifies each call. The default concurrency cap is 5 per plan. Overrides must be integers from 1 through 128.

| Input | Scheduling decision |
| --- | --- |
| Unknown or disabled tool, parse failure or non-object input | Serialize and report the specific error at dispatch. |
| Destructive or interactive definition, or `ask_user`, `agent_wait`, `manage_mcp_servers` | Serialize. |
| Other calls | Eligible for parallel work, subject to individual access and input checks. |

For six eligible lookups and one `ask_user`, at most five lookups run concurrently by default. The sixth waits for a slot and the question stays in the serial set. An entirely serial set produces a serial plan. If an action depends on a lookup, obtain its result before requesting the action in another round.

## File skills

[Skills](../../../packages/core/src/agent/skills/README.md) use `SKILL.md` frontmatter for discovery and `use_skill` to load authorized instructions. `related_tools` grants no permissions. Under the account data root, user packages live in `.agent/skills/user/<slug>/` and market packages in `.agent/skills/clawhub/<slug>/`. Web Shell sees a read-only `/skills/user/` or `/skills/clawhub/` path. Desktop uses the actual account directory. Group chat must not load private owner file skills.

Verify discovery, schema, execution and revocation across hosts and IM identities. Use controlled substitutes for external writes.

## Media tools

Use `view_media` for existing media. Transcription depends on host configuration. Image generation uses `generate_image` and requires an available image model. If the tool is missing, check the account’s active model, host capabilities and session permissions. Reference images require access to the attachment or file.

## Cross-session tools

For child execution and background waits, see [Subagents](13-SUBAGENT.md).

An owner session needs the relevant host ports and permissions. A readable session may still reject delivery.

| Tool | Inputs and behavior |
| --- | --- |
| `session_list` | Filter by `source` or `status` (`all`, `idle`, `running`, `waiting_confirmation`). Read each session’s `execution_phase`. |
| `session_read` | Pass `session_id` for recent messages. Optionally select one of `query`, `before_seq`, `after_seq` or `around_message_id`. Use `role` to filter and `has_more` to check for more visible messages. |
| `session_send` | Pass the destination `session_id` and a trimmed `message` of length 1–4000. Delivery proceeds without a second prompt after ownership and destination checks. |

List and read default to 20 items and allow up to 50. Send targets another ordinary session owned by the same account or a verified Desktop IM direct chat. The current session, groups and internal subagents are excluded. Identical content sent between the same sessions within ten minutes reuses the receipt without inserting a duplicate. Use `session_read` to check progress. See [message origin](09-MESSAGE-PROTOCOL.md) and [channel delivery](08-CHANNELS.md).

## Source guide

Follow plan and dispatch from the registry to one invocation.

[`tools/registry.ts`](../../../packages/core/src/agent/tools/registry.ts) → [`runner/tool-plan.ts`](../../../packages/core/src/agent/runner/tool-plan.ts) → [`runner/tool-execution.ts`](../../../packages/core/src/agent/runner/tool-execution.ts)
