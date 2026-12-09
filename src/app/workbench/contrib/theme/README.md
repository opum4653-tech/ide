# @ninide/ui-theme

> Theme layer. Provides light/dark themes, design tokens, motion curves, typography scales, and spacing tokens.

## Role & Boundaries

This package is a standalone UI package under `src/ninide/workbench/contrib/theme/`, following `src/ninide/workbench/ui/AGENTS.md`:

- **Package Name**: `@ninide/ui-theme`, directory `src/ninide/workbench/contrib/theme/`
- **Registration Surface**: Only registers slots inside `apply()` exported from `./client` when `SlotProvider` mounts
- **Public API**: Runtime exports are centralized in `src/index.ts`
- **Styling**: `*.module.css` is self-contained; theme tokens come from `var(--wb-*)`

## Subpath Imports

- `@ninide/ui-theme/client` — slot registration entrypoint invoked by `@ninide/ui-runtime`
- `@ninide/ui-theme/invariant` — development-time invariant helper

## TypeScript Configuration

Extends `src/ninide/workbench/contrib/tsconfig.base.client.json` and `build/tsconfigPackageBase.json`.

## Tests

Covered by the root Vitest configuration under `src/__tests__/`.

## Default theme palette

The Light Modern and Dark Modern workbench colors are mapped from the official VS Code theme sources:

- [Light Modern](https://github.com/microsoft/vscode/blob/main/extensions/theme-defaults/themes/light_modern.json)
- [Dark Modern](https://github.com/microsoft/vscode/blob/main/extensions/theme-defaults/themes/dark_modern.json)

VS Code is distributed under the MIT License; see the [Microsoft/vscode license](https://github.com/microsoft/vscode/blob/main/LICENSE.txt).

## Titlebar menus

The titlebar uses VS Code's upstream menubar styles with NinIDE's theme tokens. VS Code's menu behavior depends on internal workbench services, so the existing React actions, state, and keyboard handling remain in place.

## Dropdown menus

The upstream CSS files are copied unmodified with their original filenames into `src/styles/` and imported by `globals.css`:

- [Core dropdown styles](https://github.com/microsoft/vscode/blob/b2468ac8db8fbac4fcead2df0ebbdc9b2b5b0d02/src/ninide/base/browser/ui/dropdown/dropdown.css) (`dropdown.css`)
- [Core menubar styles](https://github.com/microsoft/vscode/blob/b2468ac8db8fbac4fcead2df0ebbdc9b2b5b0d02/src/ninide/base/browser/ui/menu/menubar.css) (`menubar.css`)
- Microsoft’s upstream `LICENSE.txt` is included alongside them.
- [Core menu behavior](https://github.com/microsoft/vscode/blob/main/src/ninide/base/browser/ui/menu/menu.ts)

NinIDE maps VS Code CSS variables to its active theme tokens. The core menu is not published as a standalone React package and depends on internal VS Code services, so existing React actions and state remain in place rather than vendoring an incomplete runtime.
