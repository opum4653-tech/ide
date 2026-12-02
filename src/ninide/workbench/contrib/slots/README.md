# @ninide/ui-slots

> Slot contract layer. Declares core slot types (`SlotMap`, `UiPlugin`, `PropsRuntime`) extended via TypeScript module augmentation by contrib UI packages.

## Role & Boundaries

This package is a standalone UI package under `src/ninide/workbench/contrib/slots/`, following `src/ninide/workbench/ui/AGENTS.md`:

- **Package Name**: `@ninide/ui-slots`, directory `src/ninide/workbench/contrib/slots/`
- **Registration Surface**: Type contracts and slot registration utilities centralized in `src/index.ts`
- **Styling**: Theme tokens come from `var(--wb-*)`

## Subpath Imports

- `@ninide/ui-slots/client` — slot registration entrypoint
- `@ninide/ui-slots/invariant` — development-time invariant helper

## TypeScript Configuration

Extends `src/ninide/workbench/contrib/tsconfig.base.client.json` and `build/tsconfigPackageBase.json`.

## Tests

Covered by the root Vitest configuration under `src/__tests__/`.
