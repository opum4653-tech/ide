# @ninide/ui-runtime

> UI runtime layer. Provides `SlotProvider`, `SlotTree`, store injection, props runtime assembly, and package auto-registration.

## Role & Boundaries

This package is a standalone UI package under `src/ninide/workbench/contrib/runtime/`, following `src/ninide/workbench/ui/AGENTS.md`:

- **Package Name**: `@ninide/ui-runtime`, directory `src/ninide/workbench/contrib/runtime/`
- **Registration Surface**: Invokes package `./client` `apply()` hooks inside `SlotProvider` mount lifecycle
- **Public API**: Runtime exports are centralized in `src/index.ts`
- **Styling**: Theme tokens come from `var(--wb-*)`

## Public API Summary

- Contracts: `SlotCoreLike`, `UiPlugin`, `UiRuntimeContext` <- `@ninide/ui-slots`

## Subpath Imports

- `@ninide/ui-runtime/client` — runtime slot registration entrypoint
- `@ninide/ui-runtime/invariant` — development-time invariant helper

## TypeScript Configuration

Extends `src/ninide/workbench/contrib/tsconfig.base.client.json` and `build/tsconfigPackageBase.json`.

## Tests

Covered by the root Vitest configuration under `src/__tests__/`.
