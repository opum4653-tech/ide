---
name: ninide-desktop-ui
description: Use when implementing or redesigning NinIDE’s React/TypeScript desktop workbench UI, including navigation, settings, agent experiences, and visual consistency.
---

# NinIDE desktop UI workflow

## 1. Discover and review theme/card standards before editing

- Read the root `AGENTS.md`, `.agents/AGENTS.md`, the applicable user
  preferences, and `src/app/workbench/contrib/AGENTS.md` for UI package work.
- **Mandatory Style & Card System Review:** Before creating or modifying any
  component, card, modal, or stylesheet, read
  `src/app/workbench/browser/styles/globals.css`, `tokens.css`, `modals.css`,
  `dropdown.css`, `settings.css`, and `messages.css` so new work matches:
  - Day Mode & Dark Mode adaptive tokens (`--wb-bg-*`, `--wb-card-bg`,
    `--wb-card-hover-bg`, `--wb-text-*`, never hardcoded single-theme blacks/whites).
  - Borderless cards & buttons (`--wb-card-border`, `--wb-button-border`) and
    single-source HiDPI hairline dividers (`--wb-divider*`).
  - Frameless titlebar clearance (`top: var(--ob-titlebar-height, 32px)`) for
    fullscreen overlays, lightboxes, and top toolbars so `- □ ×` never covers
    interactive controls.
  - Zero `!important` dialog/card overrides across feature CSS files.
- Trace the actual route, sidebar/header composition, page component, styles,
  theme tokens, localization, and neighboring tests. Do not infer the owning
  component from a screenshot alone.
- For visual work, identify the requested change and preserve unrelated
  navigation and header actions.

## 2. Place the implementation correctly

- Keep UI rendering in React/TSX and system behavior/contracts in TypeScript.
- Follow the VS Code-aligned layer map in
  `.agents/memory/project-map.md`. Reuse the existing `ninide-ui-*` package
  and slot conventions where applicable.
- Do not add a static HTML UI. `workbench.html` is only the renderer
  bootstrap.
- Do not create a second app shell, duplicate page header, or parallel
  style/token system.

## 3. Design deliberately

- Start from NinIDE’s users and the task’s actual content, not a generic
  dashboard template. Establish hierarchy, navigation, empty/error states,
  and the primary action before styling.
- Reuse `@ninide/ui-theme`, `@ninide/ui-primitives`, existing layout
  components, and locale utilities. Do not hard-code a new palette where a
  theme token exists.
- Keep icon-only controls visually quiet on the body surface; add a
  background or border only when it communicates state or hit-area needs.
- Maintain readable density, keyboard operation, visible focus, contrast,
  reduced-motion support, and narrow-window behavior.
- Keep interface language consistent with the active locale. Do not render a
  local source path as decorative page text.
- Compare against VS Code UI patterns when useful, but adapt them to NinIDE’s
  AI-agent workflows and React architecture.

## 4. Implement and verify

- Make a precise change and update directly related documentation/tests.
- Run the smallest useful package typecheck, test, lint, and UI-boundary
  validation. Build the renderer when the change affects the rendered app.
- If visual tooling is available, inspect the actual page after the change,
  including its active navigation state and relevant window size.
- Report the exact checks and any remaining failures. Do not claim that a
  design is error-free solely because it compiles.

## 5. Upstream code

When adapting code from VS Code or another open-source project:

1. Identify the exact source file and pinned revision.
2. Verify the license for that file and its dependencies.
3. Preserve copyright/license notices and record the source in the relevant
   third-party attribution file.
4. Keep the port minimal; do not import partial code that depends on hidden
   upstream services without implementing and testing those contracts.
