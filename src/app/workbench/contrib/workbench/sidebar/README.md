# @ninide/ui-sidebar

> Sidebar UI layer. Hosts conversation lists, pinned items, workspace groups, colleagues panel, and skill recommendations.

## Role & Boundaries

This package is a standalone UI package under `src/ninide/workbench/contrib/sidebar/`, following `src/ninide/workbench/ui/AGENTS.md`:

- **Package Name**: `@ninide/ui-sidebar`, directory `src/ninide/workbench/contrib/sidebar/`
- **Registration Surface**: Only registers slots inside `apply()` exported from `./client` when `SlotProvider` mounts
- **Public API**: Runtime exports are centralized in `src/index.ts`
- **Styling**: `*.module.css` is self-contained; theme tokens come from `var(--wb-*)`

## Public API Summary

- `ColleaguesPanel`, `ConversationList`, `PinnedSection`, `SkillRecommendBar`, `WorkspaceGroup`, `Sidebar`

## Subpath Imports

- `@ninide/ui-sidebar/client` — slot registration entrypoint invoked by `@ninide/ui-runtime`
- `@ninide/ui-sidebar/invariant` — development-time invariant helper

## TypeScript Configuration

Extends `src/ninide/workbench/contrib/tsconfig.base.client.json` and `build/tsconfigPackageBase.json`.

## Tests

Covered by the root Vitest configuration under `src/__tests__/`.
