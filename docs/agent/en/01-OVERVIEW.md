# Gugu Agent overview

[Index](00-INDEX.md) · [简体中文](../01-OVERVIEW.md)

Web, Desktop, linked IM accounts and scheduled triggers can start a Run. The host authenticates the caller, resolves the session and workspace, and supplies the models, data and tools authorized for this Run to the [shared runtime](../../../packages/core/src/agent/README.md).

## Following a request

For a request to summarize project progress in a note, the host first records the message and Run. Admission receipts distinguish retries of the same client message. Core assembles context and publishes the available tools. The model can then query projects and request a note write. The executor checks arguments, permissions and required confirmations. An interaction can pause the Run. The host persists events and delivers the result to a client or IM channel.

Start with [architecture](02-ARCHITECTURE.md) for host differences, [discovery](05-TOOLS-AND-SKILLS.md) for missing tools, [interactions](09-MESSAGE-PROTOCOL.md) for pending questions and [recovery](10-RELIABILITY.md) for interrupted work. See the [Web Host](../../../apps/web-host/README.md) and [Desktop](../../../apps/desktop/README.md) guides for setup.
