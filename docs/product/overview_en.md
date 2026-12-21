# Gugu personal workspace

[Documentation](../OVERVIEW_en.md) · [简体中文](overview.md) · [Product demos](../../README.md) · [System architecture](../architecture/README.md)

Gugu helps independent creators and freelancers keep track of work across projects. Link a project to an existing folder to see its files alongside stages, tasks and deadlines. You can start on desktop with a local account, without uploading files or configuring a model.

## Pick up where you left off

| Goal | Where to start | What to check |
| --- | --- | --- |
| Bring in an existing project | Link its folder in the project editor and expand subfolders in list view. | Find the same file in the library and open it in your usual editor. |
| Act on feedback | Select a passage in a Markdown preview and request a change. | Review the selection in chat, then inspect the edited file or task. |
| Keep ideas and dates together | Mention a project in notes, connect ideas on the canvas and check the calendar. | Follow a reference back to its source and verify dates and time zones. |
| Delegate work | Choose a workspace and review the agent’s actions. | Open the result from its card. Check whether the action was queued, saved or delivered. |

## Choose where your data lives

| | Desktop with a local account | Self-hosted Web Host |
| --- | --- | --- |
| Records | SQLite on this device | PostgreSQL on the server |
| Files | Personal files and authorized local folders | Per-account folders on the server |
| Agent | Runs locally using local or remote models | Runs on the server with the models and tools the instance allows |
| Backups | Back up app data and linked folders. | Back up volumes and keys, plan database upgrades and test recovery. |

Signing in switches to that account’s workspace on this device. Import existing local records explicitly. Syncing project progress does not copy the project folder to another device. Personal memory and conversations have a separate sync setting. See [sync rules](../../packages/sync/README.md) and [data handling](../security/data-handling.md).

## Verification and history

Use the [testing guide](../testing/README.md) to check account isolation, cancellation and reconnection. For deployments, test [recovery](../ops/deploy_en.md). For messaging, verify [delivery receipts](../agent/en/08-CHANNELS.md). The [original MVP](_archive/mvp.md) and [wishlist](_archive/wishlist.md) describe earlier plans.
