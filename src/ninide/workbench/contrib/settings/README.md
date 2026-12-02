# @ninide/ui-settings

> Settings UI layer. Hosts system settings panels, tab navigation, settings entry registration, and sub-panel composition.

## Role & Boundaries

This package is a standalone UI package under `src/ninide/workbench/contrib/settings/`, following `src/ninide/workbench/ui/AGENTS.md`:

- **Package Name**: `@ninide/ui-settings`, directory `src/ninide/workbench/contrib/settings/`
- **Registration Surface**: Only registers slots inside `apply()` exported from `./client` when `SlotProvider` mounts
- **Public API**: Runtime exports are centralized in `src/index.ts`
- **Styling**: `*.module.css` is self-contained; theme tokens come from `var(--wb-*)`

## Public API Summary

- Components: `HomePage`, `SettingsPanel`, `AssistantsPanel`, `PolicySettingsPanel`, `PersonalizeSettingsPanel`, `ShortcutsSettingsPanel`, `HelpSettingsPanel`, `SecuritySettingsPanel`, and related sections (`src/index.ts`).

## Subpath Imports

- `@ninide/ui-settings/client` — slot registration entrypoint invoked by `@ninide/ui-runtime`
- `@ninide/ui-settings/invariant` — development-time invariant helper

## TypeScript Configuration

Extends `src/ninide/workbench/contrib/tsconfig.base.client.json` and `build/tsconfigPackageBase.json`.

## Tests

Covered by the root Vitest configuration under `src/__tests__/`.
