---
name: zoom
description: Apply VS Code-style system-wide UI zoom for NinIDE Electron, with keyboard, mouse wheel, menu, reset, and persistence.
---

# NinIDE system zoom

## Source of truth

- Electron main window owns native zoom.
- Implement keyboard and wheel behavior in `src/ninide/code/electronMain/mainWindow.ts`.
- Expose View menu actions in `src/ninide/code/electronMain/appMenu.ts`.
- Persist zoom level through `src/ninide/code/electronMain/zoom.ts`.

## Shortcuts

- `Ctrl/Cmd + Plus` or `Ctrl/Cmd + =`: zoom in.
- `Ctrl/Cmd + Minus`: zoom out.
- `Ctrl/Cmd + 0`: reset zoom to 100%.
- `Ctrl/Cmd + mouse wheel`: zoom in/out.

## Rules

- Zoom every page and every surface together.
- Keep the zoom range finite: `-8` to `5` Electron zoom levels.
- Persist the zoom level in the Electron user-data directory.
- Restore the persisted zoom level after renderer/window startup.
- Do not use CSS `zoom` or `transform: scale()` for system zoom.
- Do not maintain a second zoom implementation in React.
- Keep UI density (`compact/standard/relaxed`) separate from system zoom.
