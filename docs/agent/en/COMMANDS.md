# Slash commands

[Index](00-INDEX.md) · [简体中文](../COMMANDS.md)

Use `/help` in the current session to see available commands and `/<command> help` for details. Availability varies by host, channel and identity.

## Web and desktop chat shortcuts

- Press ↑ on the first line to recall your previous messages loaded in this conversation. Press ↓ on the last line to move forward and restore your draft after the latest message. Only text is recalled. If you edit a recalled message, the next ↑ saves your edits as the new draft.
- Text selections, attachments, references, input methods and open command or reference menus take priority over history navigation.
- **Enter** sends a message or queues it during a run. **Shift + Enter** inserts a line break.
- **Alt + Enter** (also **⌘ + Enter** on Mac) steers the active run. When idle, it sends normally. If the run does not accept the message, it stays queued for delivery. Once shown in the conversation, it no longer appears in the queue.

Steering interrupts the foreground shell command and lets the run continue with your new instructions. Background tasks and subagents keep running. Completed actions are not rolled back.

After you switch models, the next request may include earlier images from this conversation. Start a new conversation to keep those images out of its context.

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
