# Gugu documentation

[Home](../README.md) · [简体中文](OVERVIEW.md) · [Changelog](../CHANGELOG.md)

Use the desktop app on its own, or run Web Host for browser access and optional sync. Both use the same workspace UI and agent. Each host manages its own accounts and files. Some engineering references are available only in Chinese.

## Use and operate Gugu

| Goal | Start here |
| --- | --- |
| Work with projects and local files | [Features and installation](../README.md) · [Product scope](product/overview_en.md) · [CLI](../packages/cli/README.md) |
| Install or upgrade Web Host | [First installation](quick-deploy_en.md) · [NAS, backups and recovery](ops/deploy_en.md) · [Terminal isolation](../apps/web-host/deploy/bubblewrap/README.md) |
| Choose what to sync | [Local workspaces](architecture/desktop/DATA.md) · [Sync and conflicts](../packages/sync/README.md) · [Memory](agent/en/07-MEMORY-AND-REFLECTION.md) |
| Work with the agent | [Tools and skills](agent/en/05-TOOLS-AND-SKILLS.md) · [Commands](agent/en/COMMANDS.md) · [Messaging](agent/en/08-CHANNELS.md) |
| Understand data handling | [Privacy policy](legal/en/privacy.md) · [Terms](legal/en/terms.md) · [Data and sandbox boundaries](security/data-handling.md) |
| Troubleshoot | [Known issues](ops/known-issues.md) · [Run recovery](agent/en/10-RELIABILITY.md) · [Tracing](agent/en/11-LOOPSCOPE.md) |

## Development and system design

| Area | Design and implementation |
| --- | --- |
| System architecture | [Packages and hosts](architecture/README.md) · [Backend](backend/OVERVIEW.md) · [Decisions](adr/) |
| Desktop and Web | [Desktop architecture](architecture/desktop/README.md) · [Electron](../apps/desktop/README.md) · [Fastify](../apps/web-host/README.md) |
| Frontend | [Architecture](frontend/en/ARCHITECTURE.md) · [Design](frontend/en/DESIGN.md) · [Sync](frontend/en/SYNC.md) · [Security](frontend/en/SECURITY.md) · [Testing](frontend/en/TESTING.md) |
| Identity and storage | [Accounts and API](architecture/ACCOUNTS.md) · [Permissions](architecture/PERMISSIONS.md) · [Files](backend/storage.md) · [Migrations](../packages/database/README.md) |
| Agent runtime | [Agent guide](agent/en/00-INDEX.md) · [Run lifecycle](agent/en/03-AGENT-LOOP.md) · [Subagents](agent/en/13-SUBAGENT.md) · [Core](../packages/core/src/agent/README.md) |
| Test and release | [Testing](testing/README.md) · [Performance](testing/performance.md) · [CI](ops/ci.md) · [Release](ops/release.md) · [Updater](../packages/updater/README.md) |

## Contributing and historical records

Start with the [contributor rules](../AGENTS.md) and [development index](development/README.md). [Proposals](prds/), [engineering notes](devlog/README.md), [refactoring records](refactor/) and [test reports](reports/README.md) describe specific revisions. Use the installation guides above for current deployments.
