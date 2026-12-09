# @ninide/ui-shell

> Outer shell chrome layer. Provides application window framing, titlebar controls, topbar status/actions, status bar, shortcut hints, update dialog, and theme boundary integration.

## Role & Boundaries

This package is a standalone UI package under `src/ninide/workbench/contrib/shell/`, following `src/ninide/workbench/ui/AGENTS.md`:

- **Package Name**: `@ninide/ui-shell`, directory `src/ninide/workbench/contrib/shell/`
- **Registration Surface**: Exports React components imported directly by the workbench host
- **Public API**: Runtime exports are centralized in `src/index.ts`
- **Styling**: `*.module.css` is self-contained; theme tokens come from `var(--wb-*)`

## Public API Summary

- `TitleBar`, `TopbarActions`, `TopbarTitle`, `WorkspacePicker`, `AssistantTopTabs`, `AssistantWorkbenchNav`
- `StatusBar` (bottom status bar, `shell.statusbar` slot)
- `TopbarStatusChip` (topbar status pill with state indicators)
- `ShortcutHint` (platform-aware `<kbd>` hints + `formatShortcut`)
- `UpdateDialog` (update states: `idle`, `downloading`, `ready`, `error`)
- `ThemeMenuButton`, `ThemeBoundary` (theme switcher with provider fallback)
- `TOPBAR_ACTION_SHORTCUTS` (shared shortcut chords)

## Styling

Component styles use `*.module.css` alongside global shell classes (`main-topbar__*` / `topbar-actions__*`) defined under `src/styles/`.

## TypeScript Configuration

Extends `src/ninide/workbench/contrib/tsconfig.base.client.json` and `build/tsconfigPackageBase.json`.

## Tests

Covered by the root Vitest configuration under `src/__tests__/`.
