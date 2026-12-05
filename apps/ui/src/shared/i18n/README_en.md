# i18n Directory and Writing Guide

This directory owns the UI messages and locale registry shared by Gugu 2.0 Web, Desktop, and SaaS Web. SaaS Admin maintains its own messages. Components read messages through `vue-i18n`.

## Directory structure

```text
i18n/
├── sections/
│   ├── account/          # Accounts, profile, subscription, and privacy
│   ├── admin/            # Admin navigation, configuration, and operations
│   ├── agent/            # Chat, memory, personality, and tool labels
│   ├── desktop/          # Desktop settings, onboarding, and developer tools
│   ├── shared/           # Shared UI and compatibility patches
│   └── workspace/        # Projects, files, calendar, mind, and terminal
├── messages.ts           # Composes all locale messages
├── registry.ts           # Single locale registry entry point
├── index.ts              # vue-i18n instance and locale APIs
└── types.ts              # Supported locales and locale options
```

## Writing rules

### Adding messages

1. Place copy in the owning `sections/<domain>/<feature>.ts` file.
2. Add the same keys for `zh-CN`, `ja-JP`, and `en-US`.
3. Keep key names and nesting identical in every locale.
4. Keep `messages.ts` limited to importing, composing, patching, and typing messages.
5. Put shared copy in `sections/shared/ui.ts`. Existing compatibility patches live in `sections/shared/compatibility.ts`.

Group languages in the same section file, as in LoopScope.

```ts
export const exampleUi = {
  'zh-CN': { title: 'Example', save: 'Save' },
  'ja-JP': { title: 'Example', save: 'Save' },
  'en-US': { title: 'Example', save: 'Save' },
} as const
```

### Key naming

- Use stable, readable camelCase names such as `saveSuccess` and `smtpPasswordKeep`.
- Group keys by feature, for example `profileToolUi.smtpTest`.
- Do not use Chinese, pinyin, numeric ordering, or visual-position names.
- Reuse an existing key when the meaning and context are the same.
- Use vue-i18n interpolation instead of concatenating user input.

### Copy content

- Use Simplified Chinese for Chinese copy; write natural English and Japanese rather than literal translations.
- Preserve product names, API names, filenames, commands, and technical identifiers.
- Keep copy concise. Prefer verbs for buttons and only include necessary information in hints.
- Keep punctuation, spacing, capitalization, and line breaks natural for each locale.
- Never put secrets or real user data in messages.
- Do not embed HTML in messages; use controlled interpolation or the existing safe renderer.

### Component usage

Components, composables, and services use `$t` or `useI18n()`. Do not import `locales/*.ts` directly or hard-code user-facing copy in templates and scripts. Success, error, and confirmation messages must also use i18n.

## Validation

Tests live in `apps/ui/tests/i18n/` and cover registration, locale integrity, and source references. Preserve runtime keys, interpolation parameters, and compatibility override order when moving files.

Run from `apps/ui/`:

```bash
corepack pnpm i18n:scan
corepack pnpm test:run tests/i18n
corepack pnpm typecheck
corepack pnpm build
```

Before committing, verify that locale key sets match, no user-facing copy or incorrect locale paths remain, `messages.ts` is still an assembly module, and `git diff --check` passes.
