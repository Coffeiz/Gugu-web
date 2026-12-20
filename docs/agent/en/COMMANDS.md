# Slash commands

[Index](00-INDEX.md) · [简体中文](../COMMANDS.md)

Use `/help` in the current session to see available commands and `/<command> help` for details. Availability varies by host, channel and identity.

## Checking command availability

```mermaid
flowchart TD
  A[User enters slash command] --> B[Host parses command]
  B --> C{Available here?}
  C -->|No| D[Check identity and host support]
  C -->|Yes| E{Help requested?}
  E -->|Yes| F[Show available usage]
  E -->|No| G[Check arguments and grants]
  G -->|Allowed| H[Execute and report result]
```

Use `/workspace list` to obtain an account-specific number, then `/workspace bind <number>` and `/workspace show` to verify. List workspaces again after switching accounts.

## Command reference

| Command | Purpose |
| --- | --- |
| `/status`, `/stop` | Inspect or stop work. Stopping does not undo completed writes. |
| `/compact`, `/new` | Compact old history or start a fresh conversation while retaining workspace binding and settings. |
| `/goal <objective>` | Create a goal. Manage it with `status`, `pause`, `resume` or `cancel`. |
| `/memory`, `/forget <text>` | Inspect or forget matching personal memories. |
| `/workspace show`, `/workspace list` | Check the current binding and available workspaces. |
| `/workspace bind <number>`, `/workspace personal` | Select a listed workspace or personal files. |
| `/model` | Inspect or select an available model. |
| `/auto status`, `/auto on`, `/auto off` | Inspect or change automatic mode within existing grants and mandatory confirmations. |

The [menu](../../../packages/core/src/agent/commands/menu.ts) is a catalog. Hosts authorize execution and supply availability to [help](../../../packages/core/src/agent/commands/help.ts).

`session_list`, `session_read` and `session_send` are [agent tools](05-TOOLS-AND-SKILLS.md#cross-session-tools). Describe the target conversation and task in chat without a slash prefix.

## Verify command effects

- After `/stop`, inspect cancellation and completed actions. Repeating the command must not restart the original work.
- After `/compact`, inspect the summary and retained history in the next request. Check `/forget` matches separately for long-term memory.
- After switching workspaces, run `/workspace show` and verify the next file operation’s resolved directory. Previous references still require authorization.
- For a missing command, check help filtering, host parsing and identity in order. Help text alone cannot establish permission.

## Source guide

The menu defines names and help filters available commands. Check host handlers for execution.

[`commands/menu.ts`](../../../packages/core/src/agent/commands/menu.ts) → [`commands/help.ts`](../../../packages/core/src/agent/commands/help.ts)
