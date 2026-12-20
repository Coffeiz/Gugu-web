# LoopScope Observability

[Index](00-INDEX.md) · [简体中文](../11-LOOPSCOPE.md)

LoopScope is a development and regression observability tool for Agent Runs. It records comparable Run, Round, Span, context provenance, provider usage, prefix changes, and code-location diagnostics without becoming a business source of truth.

## Tracing one tool call

```mermaid
flowchart TD
  A["Observation port"] --> B["Trace bridge"] --> C["Collector"] --> D["SQLite"] --> E["LoopScope UI"]
```

Reproduce with synthetic data in isolation. Select one Run, align model output and tool spans by round, then match each call ID to its result in the next request. If input changes, compare context provenance and the first prefix difference. For missing spans check collection and verify execution against durable events.

Traces may include full text, filenames and tool arguments. Share only necessary non-sensitive findings. Keep raw snapshots in the controlled environment.

## Boundary

Web Host and Desktop use the shared Node.js Agent observation port and [trace bridge](../../../packages/loopscope/). The trace bridge sends controlled snapshots to the TypeScript Collector and SQLite-backed LoopScope UI. Collector, HTTP, or SQLite failure must never block replies, tool execution, persistence, or channel delivery.

## Example: comparing cache usage

With 10,000 total input tokens and 6,000 cache reads, the read ratio is 60%. If reported input includes cache reads, keep the denominator at 10,000. If usage lists 4,000 fresh tokens and 6,000 cached tokens separately with no other input, add them first. Leave missing usage unknown.

Compare rounds with the same model and request format. Find the first changed system fragment, tool definition or history message. If the prefix is stable but cache reads fall, check provider cache lifetime.

## Model

Session -> Run -> context spans, LLM rounds, tool/guard spans, results, final output or error.

Useful diagnostics include context sources, message shapes, stable-prefix digests, first input change, cache anchors, tool schema digest, usage, duration, and provider capability. Digests are comparison fingerprints, not reversible content.

## Prefix Diff

Compare ordered provider input messages, ignoring object-key order but preserving array order. Report the earliest difference and classify wrapper, role, block shape, content kind, content, or message-count changes. Do not claim a comparison when inputs cannot be aligned.

## Privacy and Usage

Development traces may contain controlled input/output for diagnosis, but tokens, cookies, API keys, credentials, and ordinary visible logs must remain protected. Use provider usage only when supplied. Web development uses a same-site HttpOnly cookie for Gugu API access. LoopScope cannot execute tools or mutate Agent state. See the [Collector and UI guide](../../../loopscope/README.md).

## Source guide

Start with observation contracts and runner instrumentation.

[`observation.ts`](../../../packages/core/src/agent/observation.ts) → [`runner/observation.ts`](../../../packages/core/src/agent/runner/observation.ts)
