# @ninide/ui-settings-models

> Settings extension points layer. Declares slot contracts for model and provider configuration panels extended via module augmentation.

## Role & Boundaries

This package is a standalone UI package under `src/ninide/workbench/contrib/settingsModels/`, following `src/ninide/workbench/ui/AGENTS.md`:

- **Package Name**: `@ninide/ui-settings-models`, directory `src/ninide/workbench/contrib/settingsModels/`
- **Registration Surface**: Only registers slots inside `apply()` exported from `./client` when `SlotProvider` mounts
- **Public API**: Type contracts and extension points are centralized in `src/index.ts`
- **Styling**: Theme tokens come from `var(--wb-*)`

## Subpath Imports

- `@ninide/ui-settings-models/client` — slot registration entrypoint
- `@ninide/ui-settings-models/invariant` — development-time invariant helper

## TypeScript Configuration

Extends `src/ninide/workbench/contrib/tsconfig.base.client.json` and `build/tsconfigPackageBase.json`.

## Tests

Covered by the root Vitest configuration under `src/__tests__/`.
