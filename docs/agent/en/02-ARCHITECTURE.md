# Agent architecture

[Index](00-INDEX.md) · [简体中文](../02-ARCHITECTURE.md)

Both hosts use [Core](../../../packages/core/src/agent/). `runtime.ts` composes dependencies, `chat-service.ts` orchestrates chat, `runner.ts` prepares execution and `core.ts` advances model rounds. `run/` owns lifecycle, events, leases, checkpoints and recovery.

| Boundary | Responsibility |
| --- | --- |
| [Web Host](../../../apps/web-host/src/) | Fastify, authentication, PostgreSQL transactions, Redis coordination, process lifecycle and delivery. |
| [Desktop](../../../apps/desktop/src/main/) | Electron main process and local Core host, trusted account selection, SQLite, native files and OS permissions. |
| [Gateway](../../../packages/gateway/) | Platform transport and message adaptation. The host binds identity before the [IM scene](../../../packages/core/src/agent/scenes/) runs. |
| [UI](../../../apps/ui/) | Shared views consume host results through the appropriate transport. |

Keep common invariants, validation and lifecycle rules in Core. Inject storage, credentials and platform I/O through host ports. A [scene](../../../packages/core/src/agent/scenes/README.md) can narrow access. Model text and client-supplied IDs cannot grant access. Use the [migration contract](../../../packages/database/README.md) for cross-host changes. Observation is optional and cannot block delivery.
