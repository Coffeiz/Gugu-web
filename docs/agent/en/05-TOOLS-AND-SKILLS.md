# Tools and skills

[Index](00-INDEX.md) · [简体中文](../05-TOOLS-AND-SKILLS.md)

[Domain tool groups](../../../packages/core/src/agent/tools/README.md) define schemas, effects and handlers. Hosts supply platform ports. Scenes apply trusted identity, configuration and session grants. [Capabilities](../../../packages/core/src/agent/capabilities/) projects the resulting definitions into model declarations and a searchable catalog.

If `search_tools` rejects a name, inspect the Run catalog, grants, provider binding and host ports. Retrieve the full schema when required. Dispatch checks arguments, cancellation and execution ownership again. Destructive operations require target-bound confirmation. For uncertain writes, look up the receipt before retrying.

## File skills

[Skills](../../../packages/core/src/agent/skills/README.md) use `SKILL.md` frontmatter for discovery and `use_skill` to load authorized instructions. `related_tools` grants no permissions. Under the account data root, user packages live in `.agent/skills/user/<slug>/` and market packages in `.agent/skills/clawhub/<slug>/`. Web Shell sees a read-only `/skills/user/` or `/skills/clawhub/` path. Desktop uses the actual account directory. Group chat must not load private owner file skills.

Verify discovery, schema, execution and revocation across hosts and IM identities. Use controlled substitutes for external writes.
