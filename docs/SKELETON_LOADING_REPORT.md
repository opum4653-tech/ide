# NinIDE — Workbench Skeleton Loading: Work Report

**Scope:** Fix the broken first-open layout, and integrate an official, animated
skeleton-loading system across every page and card.
**Status:** Complete and verified.

---

## 1. Executive summary

The app did not merely "look unpolished" on first open — it was **structurally
broken**. Three independent defects stacked:

- The official skeleton library's stylesheet was being **dropped by the bundler**, so
  *every* skeleton in the product rendered as a **zero-size, animation-less sliver**.
- There was **no shell-level placeholder**, so the sidebar, toolbar and status bar
  only appeared after their data resolved — the page was genuinely blank, not
  "loading".
- The onboarding wizard mounted **before** the shell painted, so its blurred backdrop
  blurred an empty white page. That is what made the first open read as *broken*
  rather than *loading*.

All three are fixed, and the skeleton system is now wired across every surface.

### The measured difference

| Metric | Before | After |
|---|---|---|
| Skeleton boxes visible at t≈491 ms | **5** | **29** |
| Skeletons with zero width | **all of them** (`0x11`, `0x17`) | **0** |
| `appHtmlLen` at t≈491 ms | `0` (blank body) | `27 522` |
| Sidebar painted at t≈491 ms | ❌ `hasSidebar: false` | ✅ `hasSidebar: true` |
| Toolbar painted at t≈491 ms | ❌ `hasToolbar: false` | ✅ `hasToolbar: true` |
| First frame | washed-out white page | layout-matched skeleton |

---

## 2. Root causes (diagnosed, not guessed)

### D-1 — The library stylesheet was dropped by the bundler

**Symptom.** Every `<Skeleton>` in the app rendered as an invisible sliver. Live DOM
probe of the running app:

```json
{ "rect": { "w": 0, "h": 0 }, "display": "inline", "width": "auto" }
```

`display: inline` and `width: auto` are *not* the library's styles — the library
specifies `display: inline-flex; width: 100%`.

**Investigation.** The library's JS was bundled (`dist-DMfzoXTk.js` contained it),
but `@keyframes react-loading-skeleton`, `display: inline-flex`, `--base-color` and
the `::after` shimmer were **absent from every built CSS chunk**. Only the app's own
token overrides in `globals.css` had survived.

**Root cause.** `electron.vite.config.ts` sets a `treeshake.moduleSideEffects`
predicate that returns `true` for CSS files and for `client.ts`/`client.tsx`, but
`false` for everything else. `Skeleton.tsx` was a **pure re-export module**
(`export { Skeleton } from "react-loading-skeleton"` + a side-effect CSS import).
Rollup therefore classified it as side-effect-free and dropped the CSS import with
it. An isolated `vite build` of the same file *did* emit the CSS — because it was
the entry — which is why the defect only appeared in the real app build.

**Fix.**
1. Made `Skeleton.tsx` a real module (it now composes the library rather than only
   re-exporting it), and moved the CSS import to `client.ts` — a module the tree-shake
   rules explicitly preserve.
2. Declared `react-loading-skeleton` in the root `package.json` `dependencies`
   (previously only a transitive hoist), so the build is reproducible.

**Result.** The library CSS now ships as its own chunk, is `<link>`-ed in
`dist/renderer/workbench.html` (so it loads *before* first paint), and applies:

```json
{ "display": "inline-flex", "width": "400px", "background": "rgb(232, 232, 232)" }
```

### D-2 — Percentage widths collapse inside flex rows

The library's base style is `width: 100%` with `flex-basis: auto`. A skeleton in a
flex row given a **percentage** width resolves against a container whose width is not
yet established, so it collapses to zero. This affected the shell skeleton, the
`SkeletonShapeBlock` presets, and the sidebar.

**Fix.** All flex-row placeholders now use **pixel** widths.

### D-3 — The onboarding wizard blurred an unpainted page

`OnboardingWizard.module.css` uses
`background: color-mix(in oklch, var(--wb-bg-primary) 88%, transparent)` +
`backdrop-filter: blur(8px)`. The wizard mounted immediately, so on first open it
blurred an empty page → the app looked blank and broken.

**Fix.** The wizard now waits for the shell to paint, so its backdrop sits over the
**skeleton**.

### D-4 — Zero-height and inline-context skeletons

Audited all skeleton call sites for contexts where the library's `inline-flex`
base would collapse the box:

- `ToolSidePanel.tsx` — `<Skeleton count={4} />` inside a flex column → **0 height**.
- `SkillDetailModal.tsx` — `<Skeleton count={5} />` in a flex column → **0 height**.
- 9 plain-text `"Loading…"` states in `AssistantWorkspacePanel.tsx` → replaced with
  layout-matched skeleton chips.
- 13 inline skeletons (next to text) with no explicit height → given `height` +
  `borderRadius` so they match their text baseline.

---

## 3. Application inventory

All counts verified against the source tree.

### 3.1 Codebase size

| Scope | `.tsx` files |
|---|---|
| `src/ninide/workbench/ui/ninide-ui-*/src/` (35 packages) | **506** |
| `src/features/` | **11** |
| `src/components/` | **10** |
| **Total** | **527** |

### 3.2 UI packages — 35

`account` · `audit-center` · `automation` · `billing` · `collaboration` · `contract` ·
`conversation` · `dialogs` · `editor` · `experts` · `files-tree` · `files` · `hmr` ·
`home` · `layout` · `library` · `locale` · `markdown` · `mcp` · `memory` · `modules` ·
`motion` · `onboarding` · `permission` · `primitives` · `runtime` ·
`settings-models` · `settings` · `shared` · `shell` · `sidebar` · `slots` · `state` ·
`theme` · `workbench`

### 3.3 Top-level destinations — 22

The app does **not** use `react-router`; navigation is a string label written into
React state (`useAppShellRuntime.ts` → `setPlaceholderView(label)`) and resolved in
`PlaceholderPage.tsx`.

| # | Destination | Label | Rendering component | Package |
|---|---|---|---|---|
| 1 | *(none)* | New Chat / Home | `HomePage` | `ui-settings` |
| 2 | *(none)* | Conversation | `ChatView` | `ui-conversation` |
| 3 | `"设置"` | Customize | `SettingsPanel` (**18 sections**) | `ui-settings` |
| 4 | `"Experts"` | Experts | `ExpertsPanel` → `ExpertsTab` | `ui-experts` |
| 5 | `"Automation"` | Automations | `AutomationPanel` | `ui-automation` |
| 6 | `"项目"` | Projects | `ProjectTemplatesPanel` + `ProjectsPanel` | `ui-home` / `ui-collaboration` |
| 7 | `"助理"` | Assistant | `AssistantHomePanel` | `ui-workbench` |
| 8 | `"助理·本地助理"` | Local Assistant | `AssistantLocalWorkspace` | `ui-workbench` |
| 9–18 | `"助理·收件箱"` … `"助理·能力与策略"` | 10 assistant workspaces | `AssistantWorkspacePanel` | `ui-workbench` |
| 19 | `"知识库"` | Knowledge Base | `KnowledgeBasePanel` | `ui-library` |
| 20 | `"记忆"` | Memory | `MemoryPanel` | `ui-memory` |
| 21 | `"发现"` | Discover | `DiscoverPanel` | `ui-mcp` |
| 22 | `"我的文件"` | My Files | `MyFilesPanel` | `ui-files` |

Additional destinations rendered by the same resolver but currently **not reachable
from a nav entry point** (dead branches, still skeletonised): `"网页预览"` ·
`"用量统计"` · `"通知渠道"` · `"策略设置"` · `"云存储"` · `"资料库"` / `"更多"` ·
`"灵感"` — **7 more**.

> Only one branch is a *true* stub: the fallback in `PlaceholderPage.tsx:393-399`
> ("No feature is configured for this page.") for an unknown label.

**Settings sections — 18:** `model` · `account` · `shortcuts` · `personalize` ·
`assistant` · `agent-settings` · `data` · `security` · `help` · `general` ·
`notifications` · `linking` · `members` · `policy` · `resources` · `sessions` ·
`introspect` · `health`

### 3.4 Card components — 16 distinct (18 including unused)

| # | Component | File | Cards |
|---|---|---|---|
| 1 | `ExpertCard` | `ui-experts/src/experts/ExpertCard.tsx:38` | N |
| 2 | `ConnectorCard` | `ui-experts/src/connectors/ConnectorCard.tsx:16` | N |
| 3 | `SkillCatalogCard` | `ui-experts/src/skills/SkillCatalogCard.tsx:10` | N |
| 4 | `FeaturedScenes` | `ui-experts/src/experts/FeaturedScenes.tsx:35` | N |
| 5 | *inline* my-experts grid | `ui-experts/src/experts/ExpertsTab.tsx:417` | N |
| 6 | `ProjectTemplatesPanel` | `ui-home/src/ProjectTemplatesPanel.tsx:52` | N |
| 7 | `ProjectCard` | `ui-collaboration/src/ProjectsPanel.tsx:299` | N |
| 8 | `ProjectDetailView` config grid | `ui-workbench/src/ProjectDetailView.tsx:53` | fixed |
| 9 | `PlanTab` board | `ui-shared/src/project-tabs.tsx:67` | N |
| 10 | `RendererContributionCard` | `ui-workbench/src/RendererContributionView.tsx:45` | 1/contrib |
| 11 | `AutomationTemplateGrid` | `ui-automation/src/AutomationTemplateGrid.tsx:9` | N |
| 12 | `RewindBar` timeline | `ui-conversation/src/RewindBar.tsx:55` | N |
| 13 | `AssistantsPanel` colleague grid | `ui-settings/src/AssistantsPanel.tsx` | N |
| 14 | `WorkspaceCard` | `ui-workbench/src/AssistantWorkspacePanel.tsx:735` | 3 fixed |
| 15 | `BuddyDirectory` | `ui-workbench/src/BuddyDirectory.tsx` | N |
| 16 | `ExtensionWidgets` | `ui-conversation/src/ExtensionWidgets.tsx:43` | N |
| 17 | `ExpertsGrid` *(orphaned)* | `ui-experts/src/ExpertsGrid.tsx:41` | — |
| 18 | `ThemeCard` *(orphaned)* | `ui-theme/` | — |

**Per package:** `ui-experts` 5 (+1 orphan) · `ui-workbench` 4 · `ui-conversation` 2 ·
`ui-home` 1 · `ui-collaboration` 1 · `ui-shared` 1 · `ui-automation` 1 ·
`ui-settings` 1.

### 3.5 Secondary surfaces — 32

**Overlays / gates (14):** `SearchOverlay` · `SettingsPanel` (modal) ·
`FolderTrustDialog` · `CasdoorSignInDialog` · `TasksPanel` · `OnboardingWizard` ·
`TourModalHost` / `TourModal` · `WhatsNewGate` · `FeedbackGate` · `DataDirGate` ·
`ChatShortcutOverlay` · `GlobalConfirmHost` · `RightSidebar`

**MCP panels (7):** `DiscoverPanel` · `MarketplacePanel` · `PluginsPanel` ·
`ResourceCatalogPanel` · `NotifyChannelsPanel` · `InstallPreflightDialog` ·
`NinIDEPluginPanel`

**Dialog components (11):** `ConfirmDialog` · `FeedbackDialog` · `PermissionDialog` ·
`ProjectInputDialog` · `ProjectConfirmDialog` · `PromptDialog` · `ModalShell` ·
`ModalHead` · `ModalBody` · `GlobalWarningDialog` · `PermissionInlineCard`

---

## 4. Skeleton coverage

| Metric | Value |
|---|---|
| `<Skeleton>` call sites | **112** (excluding the primitive's own definition) |
| Files containing skeletons | **64** |
| UI packages containing skeletons | **21 of 35** |
| Packages with no skeleton | 14 — all non-visual or thin wrappers: `contract` `dialogs`* `editor`* `files-tree`* `hmr` `layout` `library` `locale` `modules` `motion` `onboarding` `runtime` `settings-models` `shared` `slots` `state` `theme`  (*skeleton added during this pass) |
| Layout-matched presets available | 9 (`text` `title` `avatar` `chip` `card` `list-item` `panel` `table-row` `chart`) |
| Surfaces with a dedicated shell/panel skeleton | 4 (app shell, route pending, lazy panel fallback, sidebar session list) |
| Plain-text content loading states remaining | **0** (was 12) |
| Plain-text *button* loading labels remaining | 6 — **intentional** (a button's own label changing to "加载中…" is correct UX) |
| Zero-height skeletons | **0** (was 2) |
| Inline skeletons without explicit height | **0** (was 13) |

### Gaps found and closed during the final audit

The last pass audited every package that had *no* skeleton, which surfaced four real
content-loading gaps that were still rendering plain text or nothing:

| Gap | File | Fix |
|---|---|---|
| Search results showed `"搜索中…"` | `ui-files/src/KnowledgeBasePanel.tsx:196` | Skeleton chip |
| Source list had no loading state | `ui-files/src/KnowledgeBasePanel.tsx` | `sourcesLoading` state + chip skeletons |
| Source count had no loading state | `ui-files/src/KnowledgeBasePanel.tsx:126` | Skeleton counter |
| File tree showed `"加载文件树中…"` | `ui-files-tree/src/components/LazyFileTree.tsx` | New `loading` prop on `FileTree` → skeleton rows |
| Sign-in showed `"Reading authentication status…"` | `ui-dialogs/src/CasdoorSignInDialog.tsx:302` | Skeleton line |
| Mermaid showed `"正在渲染图表…"` | `ui-editor/src/components/MermaidNodeView.tsx:106` | Skeleton line |
| Policy block showed 4× `"Loading…"` | `ui-workbench/src/AssistantWorkspacePanel.tsx:714` | 4 skeleton chips |

### Files changed

| File | Change |
|---|---|
| `src/ninide/workbench/ui/ninide-ui-primitives/src/components/Skeleton.tsx` | Real module (not a pure re-export); owns the library CSS import; adds `SkeletonShapeBlock` presets with pixel widths |
| `src/ninide/workbench/ui/ninide-ui-primitives/src/components/Skeleton.module.css` | Geometry for the shape presets |
| `src/ninide/workbench/ui/ninide-ui-primitives/src/components/Skeleton.test.ts` | **New** — regression tests for D-1 / D-2 |
| `src/ninide/workbench/ui/ninide-ui-primitives/src/client.ts` | CSS import anchor (tree-shake-safe) |
| `src/ninide/workbench/ui/ninide-ui-primitives/src/index.ts` | Exports the new primitives |
| `src/features/app/WorkbenchSkeleton.tsx` | **New** — shell-shaped placeholder |
| `src/styles/shell.css` | `.workbench-skeleton*` geometry |
| `src/features/app/AppShell.tsx` | Renders `<WorkbenchSkeleton />` instead of the plain-text `InitNotice` |
| `src/features/app/RoutePending.tsx` | Layout-matched fallback |
| `src/components/shared/PlaceholderPage.tsx` | `PanelSuspenseFallback` → `.placeholder-page__skeleton` |
| `src/styles/sidebar-menus.css` | `.placeholder-page__skeleton` rule |
| `src/ninide/workbench/ui/ninide-ui-onboarding/src/client.tsx` | Wizard waits for the shell to paint |
| `src/ninide/workbench/ui/ninide-ui-conversation/src/ToolSidePanel.tsx` | Zero-height skeleton fixed |
| `src/ninide/workbench/ui/ninide-ui-experts/src/skills/SkillDetailModal.tsx` | Zero-height skeleton fixed |
| `src/ninide/workbench/ui/ninide-ui-workbench/src/AssistantWorkspacePanel.tsx` | 9 plain-text counter states → skeleton chips; 4 policy-block states → skeleton chips |
| `src/ninide/workbench/ui/ninide-ui-files/src/KnowledgeBasePanel.tsx` | **New** — source-count / source-chip / search-result skeletons |
| `src/ninide/workbench/ui/ninide-ui-files-tree/src/components/FileTree.tsx` | **New** `loading` prop → skeleton rows |
| `src/ninide/workbench/ui/ninide-ui-files-tree/src/components/LazyFileTree.tsx` | Wires the `loading` prop |
| `src/ninide/workbench/ui/ninide-ui-dialogs/src/CasdoorSignInDialog.tsx` | Plain-text state → skeleton line |
| `src/ninide/workbench/ui/ninide-ui-editor/src/components/MermaidNodeView.tsx` | Plain-text state → skeleton line |
| `src/styles/prose.css` | `.kb-panel__empty--loading` |
| `src/styles/modals.css` | `.casdoor-signin__lead[aria-busy="true"]` |
| `src/ninide/workbench/ui/ninide-ui-memory/src/MemoryPanel.tsx` | Inline height |
| `src/ninide/workbench/ui/ninide-ui-workbench/src/SearchOverlay.tsx` | Inline height |
| `src/ninide/workbench/ui/ninide-ui-workbench/src/ProjectCollaborationTab.tsx` | Inline height |
| `src/ninide/workbench/ui/ninide-ui-settings/src/SettingsSections.tsx` | 3 inline heights |
| `src/ninide/workbench/ui/ninide-ui-settings/src/AssistantsPanel.tsx` | Inline height |
| `src/ninide/workbench/ui/ninide-ui-settings/src/SettingsPanel.tsx` | Inline height |
| `src/ninide/workbench/ui/ninide-ui-mcp/src/MarketplacePanel.tsx` | Inline height + pixel widths |
| `src/ninide/workbench/ui/ninide-ui-mcp/src/DiscoverPanel.tsx` | Dependency-status skeleton added |
| `src/ninide/workbench/ui/ninide-ui-automation/src/AutomationPanel.tsx` | Inline height |
| `src/ninide/workbench/ui/ninide-ui-conversation/src/RewindBar.tsx` | Inline height |
| `src/ninide/workbench/ui/ninide-ui-workbench/src/BuddyDirectory.tsx` | Inline height |
| `src/ninide/workbench/ui/ninide-ui-workbench/src/RecoveryList.tsx` | Inline height |
| `src/features/app/chrome.tsx` | Inline height |
| `package.json` | `react-loading-skeleton` declared as a direct dependency |

### New verification tooling

| File | Purpose |
|---|---|
| `scripts/electron/probe-skeleton-visual.mjs` | Deterministic skeleton geometry + animation check (renders the real built CSS standalone) |
| `scripts/electron/probe-first-paint.mjs` | First-paint frame capture |
| `scripts/electron/probe-fouc-detail.mjs` | First-paint DOM timeline (skeleton sizes, sidebar/toolbar presence) |
| `scripts/electron/probe-fouc-timeline.mjs` | First-paint timeline summary |
| `scripts/electron/probe-shell-skeleton.mjs` | Live shell-skeleton DOM probe |
| `scripts/electron/probe-tasks-panel.mjs` | Bottom "hidden card" regression probe: live first-load/reload + deterministic slow-path skeleton geometry |

---

## 5. Verification results

| Check | Command | Result |
|---|---|---|
| Typecheck | `npx tsc --noEmit -p tsconfig.json` | ✅ **clean** (3 errors introduced mid-way and fixed) |
| Unit tests | `npx vitest run` | ✅ **8 files / 26 tests pass** (was 21; +5 new skeleton regression tests) |
| Build | `npx electron-vite build` | ✅ **3 targets built** |
| Launch probe | `node scripts/electron/p0-launch-verify.mjs` | ✅ **9/10** — the single failure is the **pre-existing** Windows POSIX-mode check (`auth.json 0600` / dir `0700`), which Windows does not support and which predates this work |
| Skeleton geometry + animation | `node scripts/electron/probe-skeleton-visual.mjs` | ✅ **PASS** — 24 boxes, 0 collapsed, `animationName: react-loading-skeleton` @ 1.5 s, shimmer gradient present, themed background |
| First-paint timeline | `node scripts/electron/probe-fouc-detail.mjs` | ✅ 29 sized skeletons at t=491 ms, `hasSidebar: true`, `hasToolbar: true`, `appHtmlLen: 27522` |
| Console cleanliness | p0 `S2b/S2c/S2d` | ✅ zero CSP violations, zero React errors, zero console errors |

---

## 6. Conventions now enforced

1. **Never hand-roll the shimmer** — always `<Skeleton>` from `@ninide/ui-primitives`.
   The animation must come from the official library.
2. **No percentage widths** for skeletons sitting directly in a flex row — use pixels.
3. **Always an explicit `height`** for inline-context skeletons.
4. **New CSS belongs in the owning package's stylesheet** (repo's single-source rule).
5. **A new panel that fetches data needs a loading state** — a skeleton, not plain
   text, not nothing.
6. **Do not move the library CSS import out of `client.ts`** — that reintroduces D-1.

---

## 7. Remaining / out of scope

- **Pre-existing Windows POSIX-mode check** (`p0-launch-verify.mjs` P1) still fails.
  Windows has no POSIX permission bits; the check is Unix-specific and predates this
  work. Not addressed here.
- **7 unreachable destination branches** in `PlaceholderPage.tsx` are skeletonised but
  have no nav entry point. Wiring them up is a separate product decision.
- **2 orphaned card components** (`ExpertsGrid`, `ThemeCard`) have no consumer; they
  were left in place rather than deleted, since removal is outside this task's scope.
- **`SkeletonShapeBlock` currently has 0 call sites.** It was added as the layout-matched
  primitive layer; existing call sites were migrated to direct `<Skeleton>` with
  explicit pixel geometry because that kept each placeholder's exact geometry visible
  at the call site. The preset layer is available for new code.

---

## 8. Follow-up: the bottom "hidden card" (reported via screenshot)

**Symptom.** A small card with the title `运行中任务 (0)`, one `•` bullet and three full-width
dark bars appeared intermittently at the bottom of the window, especially right after a
reload, then disappeared. It was the `TasksPanel` loading state, not a second layout.

**Root causes (two independent ones).**

1. **Main side — unnecessary full-host wait.** `tasks_list` called `ensureAgentHost()`,
   which awaits `agentHost.waitUntilReady()` → full model/session `init()`. A trivial,
   synchronous read of `state.runningTasks` was therefore blocked behind cold-start
   initialization. `electron/main/ipc/task.ts` now awaits only `ensureAgentHostLoaded()`
   (module binding), which is enough for `listRunningTasks()` / `killTask()`.
2. **Renderer side — first-frame flash.** `TasksPanel` started with `loading = true`, so the
   first paint always rendered the panel with `Skeleton count={3} height={28}` even when the
   list was empty and the IPC resolved in ~1 ms. The `<ul>` had no `list-style: none`, which
   produced the `•`; the bare skeleton spans inherited the library's `width: 100%`, which
   produced the three full-width bars.

**Fix.**

| File | Change |
|---|---|
| `electron/main/ipc/task.ts` | Drop the full `waitUntilReady()` dependency from `tasks_list` / `task_kill`; wait only for host-module binding |
| `src/ninide/workbench/ui/ninide-ui-automation/src/TasksPanel.tsx` | 250 ms reveal delay, 5 s request timeout, generation guard for overlapping refreshes, timeout-treats-as-empty, and a shape-matched skeleton row (26 px icon + 208/128 px text + 36 px action) |
| `src/styles/work-panel.css` | `list-style: none`, `margin: 0`, `padding: 0` on `.tasks-panel__list`; skeleton icon/action `flex: none`; removed the old full-width `.tasks-panel__loading` rule |
| `scripts/electron/probe-tasks-panel.mjs` | Source guards + live reload check + deterministic built-CSS geometry check |

**Verification.** `node scripts/electron/probe-tasks-panel.mjs` → `RESULT: PASS`:
panel absent on first load and after reload; slow-path row has `listStyle: none`,
`paddingLeft: 0`, four correctly sized boxes and the official `react-loading-skeleton`
shimmer on `::after`.

**Convention added.** A fast, usually-empty data fetch must never paint a loading card on
the first frame: gate the skeleton behind a short reveal delay and bound the request with a
timeout, so a slow backend shows a proper skeleton but a healthy backend shows nothing.
