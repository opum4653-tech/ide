# @ninide/ui-shared

> Cross-package shared UI utilities. Provides `McpEndpointCard`, `projectPicker`, `projectTabs`, `homeScenes`, and `useHorizontalScroll`.

## Role & Boundaries

This package is a standalone UI package under `src/ninide/workbench/contrib/shared/`, following `src/ninide/workbench/ui/AGENTS.md`:

- **Package Name**: `@ninide/ui-shared`, directory `src/ninide/workbench/contrib/shared/`
- **Registration Surface**: Only registers slots inside `apply()` exported from `./client` when `SlotProvider` mounts
- **Public API**: Exports are centralized in `src/index.ts`
- **Styling**: `*.module.css` is self-contained; theme tokens come from `var(--wb-*)`

## Subpath Imports

- `@ninide/ui-shared/client` — slot registration entrypoint invoked by `@ninide/ui-runtime`
- `@ninide/ui-shared/invariant` — development-time invariant helper

## TypeScript Configuration

Extends `src/ninide/workbench/contrib/tsconfig.base.client.json` and `build/tsconfigPackageBase.json`.

## Tests

Covered by the root Vitest configuration under `src/__tests__/`.
