# Slash commands

[Index](00-INDEX.md) · [简体中文](../COMMANDS.md)

Use `/help` in the current session to see available commands and `/<command> help` for details. Availability varies by host, channel and identity.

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
