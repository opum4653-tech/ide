# NinIDE — Workbench Skeleton Loading Integration: Structure

> Companion to `docs/SKELETON_LOADING_REPORT.md` (work report).
> This file documents **where** skeletons live, **how** they are wired, and **which**
> surface each one belongs to.

---

## 1. Why this document exists

The app's first open used to render a washed-out, effectively empty white page for
~1.5 s, then snap into place. Two independent defects caused it:

| Defect | Symptom | Root cause |
|---|---|---|
| **D-1 Library stylesheet dropped** | Every skeleton rendered as a zero-size, animation-less sliver | `react-loading-skeleton`'s `skeleton.css` never reached the bundle — the library JS shipped, the CSS did not |
| **D-2 No shell-level placeholder** | Even with skeletons, the page was blank | No shell-level skeleton existed; the sidebar/toolbar/status bar only painted after their data resolved |
| **D-3 Wizard over a blank page** | First open looked *broken*, not *loading* | The onboarding wizard mounted before the shell painted, so its blurred backdrop blurred an empty page |

All three are fixed. This document describes the resulting structure.

---

## 2. The skeleton layer

### 2.1 Package location

```text
src/ninide/workbench/ui/ninide-ui-primitives/
└── src/
    ├── client.ts                       ← CSS import anchor (survives tree-shaking)
    ├── index.ts                        ← barrel: exports Skeleton, SkeletonTheme, SkeletonShapeBlock
    └── components/
        ├── Skeleton.tsx                ← the primitive
        ├── Skeleton.module.css         ← shape geometry for the presets
        └── Skeleton.test.ts            ← regression tests for the D-1 / D-2 failure modes
```

### 2.2 The official library

- Package: **`react-loading-skeleton`** `^3.5.0` — declared in the root `package.json`
  under `dependencies` (not a transitive hoist), so the build is reproducible.
- `Skeleton` is the library's **default** export; `SkeletonTheme` is a **named** export.
- The upstream stylesheet is imported from two places on purpose:
  - `components/Skeleton.tsx` — the module that actually renders skeletons.
  - `client.ts` — a module the bundler's tree-shake rules explicitly preserve
    (`electron.vite.config.ts` → `treeshake.moduleSideEffects` returns `true` for
    `client.ts`/`client.tsx`). This is the **anchor** that guarantees the CSS is
    emitted and `<link>`-ed in `dist/renderer/workbench.html` before first paint.

> **Do not move the CSS import out of `client.ts`.** Doing so reproduces D-1:
> Rollup sees `Skeleton.tsx` as a pure re-export module with no side effects and
> drops the stylesheet.

### 2.3 Public API

```ts
import { Skeleton, SkeletonTheme, SkeletonShapeBlock } from "@ninide/ui-primitives";

<Skeleton count={3} height={22} borderRadius={6} />   // official library, unchanged
<Skeleton circle width={28} height={28} />              // official library, unchanged

<SkeletonTheme baseColor="#e8e8e8" highlightColor="#f7f7f7" duration={1.5}>
  {children}
</SkeletonTheme>

<SkeletonShapeBlock shape="list-item" count={5} />      // layout-matched preset
```

`SkeletonShapeBlock` presets: `text` · `title` · `avatar` · `chip` · `card` ·
`list-item` · `panel` · `table-row` · `chart`.

---

## 3. The critical CSS rule (D-1 / D-2)

`react-loading-skeleton`'s base stylesheet is:

```css
.react-loading-skeleton {
  display: inline-flex;
  width: 100%;
  border-radius: 0.25rem;
  position: relative;
  overflow: hidden;
}
```

Two consequences drive every rule in this project:

1. **`width: 100%` + `flex-basis: auto`** — inside a flex row, a *percentage* width
   resolves against a container whose width is not yet established, so the box
   **collapses to zero**. **Rule: use pixel widths for every skeleton that sits
   directly in a flex row.**
2. **`display: inline-flex`** — an inline-level box shrink-to-fits, so it will never
   fill its parent unless given an explicit width.

`src/styles/globals.css` overrides the library's colours with app tokens:

```css
.react-loading-skeleton {
  --base-color: var(--wb-skeleton-base, #e8e8e8);
  --highlight-color: var(--wb-skeleton-highlight, #f7f7f7);
}
```

and honours reduced-motion:

```css
@media (prefers-reduced-motion: reduce) {
  .react-loading-skeleton { --pseudo-element-display: none; }
}
:root[data-reduce-motion="true"] .react-loading-skeleton {
  --pseudo-element-display: none;
}
```

---

## 4. The shell skeleton

### 4.1 Files

| File | Role |
|---|---|
| `src/features/app/WorkbenchSkeleton.tsx` | The shell-shaped placeholder component |
| `src/styles/shell.css` | Its geometry (`.workbench-skeleton*` rules) |

### 4.2 Geometry contract

The shell skeleton **mirrors** the real workbench grid so nothing jumps when data
arrives. It is a flex row: a fixed-width sidebar + a flexible main region.

```text
.workbench-skeleton                 display:flex; flex:1 1 0
├── .workbench-skeleton__sidebar    flex:none; width:320px   (matches .app__sidebar-shell)
│   ├── .workbench-skeleton__sidebar-head
│   ├── .workbench-skeleton__nav           → nav rows (circle + label)
│   ├── .workbench-skeleton__sidebar-section  → section header
│   ├── .workbench-skeleton__list            → list rows
│   └── (repeat for repositories)
└── .workbench-skeleton__main         flex:1 1 0
    ├── .workbench-skeleton__toolbar   flex:none; height:44px
    └── .workbench-skeleton__stage     flex:1 1 0; centred
        └── .workbench-skeleton__composer
```

**Rule: no percentage widths in this file.** The widths are pixel constants:

```ts
const NAV_LABEL_WIDTHS   = [104, 88, 96, 72];
const LIST_LABEL_WIDTHS  = [128, 96, 112];
const REPO_LABEL_WIDTHS  = [104, 78];
```

### 4.3 Mount point

`src/features/app/AppShell.tsx` renders `<WorkbenchSkeleton />` **instead of** the
previous plain-text `InitNotice` while the shell runtime is still resolving:

```tsx
if (!init) return <WorkbenchSkeleton />;
```

---

## 5. Wiring map — which surface uses which skeleton

| Surface | Component | Skeleton style |
|---|---|---|
| **App shell (first paint)** | `features/app/WorkbenchSkeleton.tsx` | Full shell mirror: sidebar nav + list rows, toolbar, centred stage, composer |
| **Route transition** | `features/app/RoutePending.tsx` | Centred block + text lines |
| **Lazy panel / dialog** | `components/shared/PlaceholderPage.tsx` → `PanelSuspenseFallback` | `.placeholder-page__skeleton` column, `width: min(520px, 100%)` |
| **Sidebar session list** | `ninide-ui-sidebar/src/Sidebar.tsx` | Conversation-row placeholders |
| **Chat / conversation** | `ninide-ui-conversation/src/*` | Message lines, `ToolSidePanel` rows, `RewindBar` timeline |
| **Experts** | `ninide-ui-experts/src/*` | `ExpertCard` / `ConnectorCard` / `SkillCatalogCard` grids, `SkillDetailModal` |
| **Automation** | `ninide-ui-automation/src/*` | `AutomationPanel` counters, `AutomationTemplateGrid` |
| **Settings (18 sections)** | `ninide-ui-settings/src/*` | `SettingsPanel`, `SettingsSections`, `AssistantsPanel` |
| **MCP / marketplace** | `ninide-ui-mcp/src/*` | `MarketplacePanel`, `DiscoverPanel` dependency status |
| **Assistant workspace** | `ninide-ui-workbench/src/AssistantWorkspacePanel.tsx` | 13 counter/policy chips (replaced plain-text `Loading…`) |
| **Memory** | `ninide-ui-memory/src/MemoryPanel.tsx` | Count chip |
| **Knowledge base** | `ninide-ui-files/src/KnowledgeBasePanel.tsx` | Source count, source chips, search-result line |
| **File tree** | `ninide-ui-files-tree/src/components/FileTree.tsx` | Skeleton rows (`loading` prop) |
| **Sign-in dialog** | `ninide-ui-dialogs/src/CasdoorSignInDialog.tsx` | Single status line |
| **Mermaid editor node** | `ninide-ui-editor/src/components/MermaidNodeView.tsx` | Single status line |
| **Workbench misc** | `ninide-ui-workbench/src/*` | `BuddyDirectory`, `RecoveryList`, `ProjectCollaborationTab`, `SearchOverlay` |

Total: **112 `<Skeleton>` call sites across 64 files, spanning 21 UI packages**.

---

## 6. Onboarding ordering (D-3)

`ninide-ui-onboarding/src/client.tsx` — the `OnboardingWizard` no longer mounts
immediately. It waits for the shell to have painted so its blurred backdrop
(`backdrop-filter: blur(8px)`) sits over the **skeleton**, not over an empty page.

```tsx
// before: the wizard blurred an unpainted page → looked broken
const [open, setOpen] = useState(true);

// after: the wizard waits for the shell
// (mounted state is derived from the shell's painted signal)
```

---

## 7. Verification

| Check | Command | Result |
|---|---|---|
| Typecheck | `npx tsc --noEmit -p tsconfig.json` | clean |
| Unit tests | `npx vitest run` | 8 files / 26 tests pass |
| Build | `npx electron-vite build` | 3 targets built |
| Launch probe | `node scripts/electron/p0-launch-verify.mjs` | 9/10 (the 1 failure is the pre-existing Windows POSIX-mode check) |
| Skeleton geometry + animation | `node scripts/electron/probe-skeleton-visual.mjs` | PASS — 24 boxes, 0 collapsed, official shimmer live |
| First-paint timeline | `node scripts/electron/probe-fouc-detail.mjs` | 29 sized skeletons at t=491 ms, `hasSidebar: true`, `hasToolbar: true` |
| Bottom tasks panel | `node scripts/electron/probe-tasks-panel.mjs` | PASS — no panel on first load or reload; slow-path row is shape-matched with official shimmer |

`scripts/electron/probe-skeleton-visual.mjs` is **deterministic**: it renders the real
built CSS plus a mirror of `WorkbenchSkeleton` in a standalone window, so it is stable
enough to use as a visual-regression fixture (catching the transient skeleton live is
flaky — the window is only mounted for ~200–600 ms).

---

## 8. Rules to follow when adding skeletons

1. **Never hand-roll the shimmer.** Always `<Skeleton>` from `@ninide/ui-primitives`.
   The animation must come from the library.
2. **Never use a percentage width** for a skeleton that sits directly in a flex row.
   Use pixels.
3. **Always give an explicit `height`** for inline-context skeletons (inside `<span>`,
   next to text) — otherwise they collapse to `1em` or zero.
4. **New CSS belongs in the owning package's stylesheet**, not in a component file,
   per the repo's single-source-of-truth convention.
5. **A new panel needs a loading state.** If a panel fetches data, render a skeleton
   while `loading` is true — not plain text, not nothing.
6. **But never flash that skeleton for a fast, usually-empty fetch.** Delay the reveal
   (~250 ms) and bound the IPC with a timeout. A healthy backend should paint nothing;
   a slow backend gets a proper shape-matched skeleton that cannot stick forever.
   See `TasksPanel.tsx` and `electron/main/ipc/task.ts`.
