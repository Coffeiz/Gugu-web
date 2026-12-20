# Frontend Testing Guidelines

## Test Layers

- Put all Vitest tests under `apps/ui/tests/<feature-domain>/`, grouping pure functions, stores, composables, InteractionSync, race logic, and style regressions by product feature or cross-module domain. Keep `apps/ui/src/shared/` for production code only.
- Test cross-component page flows with Playwright under apps/ui/e2e/. Deterministic paths belong to test:e2e:stable. Filesystem cases must create unique fixtures and clean up only those fixtures after each test; they must not depend on existing test-account content.
- E2E uses a running instance of the app by default. Change the environment with PLAYWRIGHT_BASE_URL instead of starting another frontend/backend inside the test.

## Common Commands

```bash
corepack pnpm --filter ./apps/ui run typecheck
corepack pnpm --filter ./apps/ui run typecheck:strict
corepack pnpm --filter ./apps/ui run test:run
corepack pnpm --filter ./apps/ui run test:css-glass
corepack pnpm --filter ./apps/ui run test:ui-dialogs
corepack pnpm --filter ./apps/ui run build
corepack pnpm --filter ./apps/ui run test:e2e:stable
```

Run the smallest set for the changed area, but always run typecheck before commit. Shared component, theme, and sync changes require the relevant regression tests.

## Required Contracts

- InteractionSync: immediate apply, success convergence, failure rollback, protection from stale failures, and no duplicate refresh from same-client Live echoes.
- Forms and shared controls: props/emits, keyboard focus, disabled, light/dark themes, selected/hover states, and cancellation paths.
- Runtime interaction: drag landing, proxy/target handoff, surface registration, stable node identity, and no duplicate hover or opacity 1 -> 0 -> 1 flash while the pointer remains on the card.
- Markdown and links: reject dangerous protocols, sanitize HTML, and route gugu:// actions only through the controlled dispatcher.
- Localization: Chinese, Japanese, and English must not overflow. New copy must be registered through the i18n registry and pass completeness checks.

## Browser Acceptance

- Browser comments and screenshots are investigation clues. Final validation must inspect the actual DOM, computed styles, and interaction result.
- Check both light and dark themes. For drag, Teleport, or animation changes, check pointer retention, rapid repeated actions, and failure rollback.
- Performance traces, console probes, and temporary diagnostics are for investigation only and must be removed before commit.
- Failed-test test-results/, traces, and screenshots are diagnostic artifacts and must not be added to product commits.

## CI Language Convention

- Playwright E2E in CI uses Simplified Chinese as the default locale (`zh-CN`) and explicitly sets the test user's language preference. The main flow must not depend on the browser or host language settings.
- Prefer stable `data-testid`, role, aria-label, form name, and URL selectors. Do not use visible Chinese copy as the only selector.
- When text must be asserted, the main CI flow asserts Chinese resources. English and Japanese run in a separate locale matrix or smoke suite instead of sharing fragile text selectors.
- For every new page, component, or visible string, make the `zh-CN` E2E path pass first, then add overflow, missing-translation, and critical-path checks for other locales.
- Test fixtures, seed data, snapshot titles, and test-user-visible content use Chinese consistently and must not depend on a real user's language preference.
