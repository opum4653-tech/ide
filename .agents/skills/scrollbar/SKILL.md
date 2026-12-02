---
name: scrollbar
description: Apply NinIDE's single VS Code-style scrollbar system across dropdowns, menus, sidebars, pages, panels, and editors.
---

# NinIDE scrollbar skill

## Source of truth

Use `src/ninide/workbench/browser/styles/scrollbars.css` for every global
scrollbar surface.

Do not create page-local, package-local, dropdown-local, or sidebar-local
scrollbar implementations.

## Required behavior

- Scrollbar width: 6px on both axes.
- Use no always-visible track.
- Scrollbars stay transparent until the scroll surface is hovered or focused.
- On hover/focus, the thumb uses `--wb-scrollbar-thumb`.
- Active thumb uses `--wb-scrollbar-thumb-hover`.
- Track and corner stay transparent.
- No persistent gutter reservation unless the viewport owner requires it.
- Preserve `overflow-y`, `overflow-x`, `overscroll-behavior`, and scroll
  performance properties for each surface; only centralize scrollbar styling.
- Do not use Monaco-only or VS Code vendored scrollbar runtime CSS as a second
  application scrollbar system.

## Apply to

- Left and right sidebars
- Model and project dropdowns
- Plus/add menus and submenus
- Chat history and message pages
- Settings and modal scroll regions
- File trees, panels, editors, and search overlays

## Do not

- Add `::-webkit-scrollbar` blocks to another stylesheet.
- Replace `DomScrollableElement` floating overlay scrollbars in `max-height` flex popups (e.g. `ModelSelector.tsx`) with gutter-reserving native scrollbars. For `DomScrollableElement` inside a `max-height` flex container, always set an explicit `maxHeight` on the inner scrollable list element and call `requestAnimationFrame(() => scrollable.scanDomNode())` after portal commit so the floating 6px overlay scrollbar appears without taking layout width or showing arrow buttons.
- Set a different scrollbar width for a page, sidebar, or dropdown.
- Add decorative scrollbar tracks, borders, shadows, or card backgrounds.
- Hide overflow content by replacing it with custom scrolling containers.
