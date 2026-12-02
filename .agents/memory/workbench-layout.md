# NinIDE workbench layout

Last updated: 2026-11-25

## Shell ownership

- The left history sidebar and right tool sidebar are peer workbench surfaces.
- Both open sidebars use `--ninide-shell-chrome-bg` as their background.
- Neither open sidebar has a visible border or resize-sash line.
- Both sidebars are resizable and keep their widths in localStorage:
  - left: `ninide.sidebar.width`
  - right: `ninide.rightSidebar.width`
- The right activity rail remains a 52px floating rail while its sidebar is closed.
- The closed right activity rail is vertically centered and attached to the
  main frame's right edge with no right-side gap.
- It uses the theme main body background (`--wb-bg-primary`) and only the left
  edge corners are rounded.
- No right-sidebar tool option is active by default.
- The selected project/workspace is shown in the bottom project row of the open
  right sidebar using the same workspace system as the composer.
- Closing the right sidebar must not close or remount the active chat route.
- The floating Assistant/secondary-sidebar launcher is removed; it must not
  be restored as a fixed right-edge overlay.

## Workspace routing

- The shared workbench header belongs to the workspace page, not the left or right sidebar.
- Chat and New Chat content are separate workspace destinations rendered inside a
  bounded page surface.
- The page boundary belongs to `.app__workspace-panel`, not `.app__main`.
- There is no chat card, rounded workspace frame, or artificial border.
- `.app__workspace-panel` is a direct full-size workbench surface with no margin,
  radius, border, clipping, or isolation behavior.
- Chat content keeps the existing 800px centered inner/footer width.
- Opening the right sidebar shrinks the existing workspace surface; it must not
  create any card or border.
- Settings remains a full workspace editor destination and does not add the chat
  page border.

## Right tool routing

- The right open sidebar shows tool options as a responsive square grid.
- A tool option opens a separate right-side workspace panel.
- The workspace panel owns the VS Code-style tab strip and navigation/list/detail
  split.
- The workspace panel must not add an extra left/right separator border to the
  chat page. It occupies the page layout as an editor side panel.

## Composer plus menu and projects

- The composer `+` menu uses NinIDE's shared VS Code-style dropdown/menu tokens
  and 28px menu-row rhythm, not a separate visual system.
- Submenus use the same menu surface tokens.
- Folder selection is implemented through Electron `openDirectory`.
- Selecting a project creates/updates it through `workspace:create`, refreshes
  the workspace registry, and updates the active cwd.

## Borderless fields

- All input, textarea, and select fields have no border, focus outline, or
  box shadow. Search fields in model/project dropdowns stay borderless.

## Global context menu

- Applies to all renderer pages at the app-root level.
- Preserves native/custom menus when they call `preventDefault()` or contain
  `[data-ninide-native-context-menu]`; Monaco editors keep their own menu.
- Visual structure follows VS Code's context menu/action menu pattern: compact
  28px rows, 4px menu padding, 4px radius, 1px menu border, shortcut labels,
  disabled actions, and horizontal action separators.
- Official source port reference:
  - VS Code revision `3c3f56db86a4034c108ae3642c8a58173d31b1ae`
  - `src/vs/base/browser/ui/contextview/contextview.ts`
  - `src/vs/base/browser/ui/menu/menu.ts`
  - `src/vs/base/common/actions.ts`
- VS Code MIT license notice remains in the upstream repository; NinIDE uses
  the behavior and layout pattern without vendoring VS Code runtime code.
- Plan, Tasks, file changes, file tree, browser preview, artifacts, and canvas
  content must remain in that panel instead of creating independent page surfaces.
- Closing a tool tab closes only the tab/panel; closing the right sidebar hides
  the activity tools and leaves the chat route mounted.

## Loading states

- All loading surfaces use `react-loading-skeleton` through the shared
  `@ninide/ui-primitives` `Skeleton` and `SkeletonTheme` exports.
- `globals.css` owns a renderer-wide shimmer fallback/keyframe so skeleton
  animation remains active even if package CSS is not bundled at a route boundary.
- Reduced-motion mode disables the shimmer pseudo-element.

## Scrollbars

- `src/ninide/workbench/browser/styles/scrollbars.css` is the only application scrollbar system.
- Sidebars, dropdowns, menus, pages, panels, editors, and scroll regions use
  the same 6px thin hover-reveal scrollbar.
- Do not add width/color/track overrides in page or component styles.

## System zoom

- Electron native webContents zoom is the only system zoom implementation.
- Ctrl/Cmd +, -, 0 and Ctrl/Cmd + mouse wheel are supported.
- Zoom is persisted in Electron user data.

## Composer file changes

- Pending file edits appear in a compact bar directly above the composer.
- The bar is hidden when no diff-backed tool edits exist.
- `Keep` accepts the current aggregated file signature.
- `Undo` rewinds file changes to the latest file checkpoint.
- `Copy` copies the changed-path and line-stat summary.
