# NinIDE — System Core Architecture & Folder/File Structure

> **Master Documentation Index:** See [`docs/README.md`](./README.md) and [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) before modifying Brain, Tool, Memory, Orchestration, or Security subsystems.
> **Core Architectural Invariant:** Ninsor maintains **ONE canonical Brain (`src/app/platform/agent/node/brain/`)**, one canonical Tool Registry (`src/app/platform/agent/node/tools/`), and one canonical owner per responsibility — never parallel Brains or duplicate stores.

## 1. High-Level Process Architecture

NinIDE follows a strict multi-process Electron + Microsoft VS Code-inspired layered architecture mapped under `src/app/`:

1. **Electron Main Process (`src/app/code/electronMain/`) — 9 Clean Domain Folders**:
   - Owns agent slot orchestration & worker host adapter (`agent/`), authentication & workspace scope (`authentication/`), app lifecycle & storage bootstrap (`bootstrap/`), Playwright official browser backend (`browser/`), collaboration host mounting (`collaboration/`), crashpad/flightRecorder/audit diagnostics (`diagnostics/`), IPC routers including agent IPC & stream transport (`ipc/`), local harness HTTP/WS server (`localServer/`), and Electron window/tray/menu/workspace analyzer (`window/`).
2. **Preload Bridge (`src/app/code/electronPreload/`)**:
   - Exposes a context-isolated `electronAPI`; the agent API is implemented in `agentBridge.ts` and routes through the shared invoke/event allowlists and bridge-health handling. Renderer code never imports Node/Electron internals directly.
3. **Platform Layer (`src/app/platform/`) — 8 Cohesive Domains**:
   - Unified backend AI agent (`agent/` — zero Electron/UI coupling, wired via `AgentHostDeps` ports), authentication (`authentication/`), product/logging/types/sessions/rendererHost (`environment/`), extension host/SDK/MCP (`extensions/`), filesystem/KB/trust (`files/`), calendar/email/collaboration (`integrations/`), SQLite persistence & stores (`storage/`), and terminal/theme/LSP (`workspace/`).
4. **Renderer & VS Code-Aligned UI (`src/app/{base,editor,workbench}/`)**:
   - React + TypeScript workbench layered into `base/`, `editor/`, `workbench/browser/` shell + hooks + stores + token styles, and `workbench/contrib/` organized into 8 cohesive feature domains (`chat/`, `editor/`, `extensions/`, `files/`, `settings/`, `terminal/`, `ui/`, `workbench/`) mapped via `@app/*` aliases in [`build/tsconfigPackageBase.json`](../build/tsconfigPackageBase.json).
   - **Strict UI & Chat Card Rules (`docs/uiRules.md` & `docs/chatAndAgentSystem.md`):** ALL Chat Page cards, Sub-Agent cards, Browser controls, borders, radii, scrollbars, dialogs, and theme tokens MUST strictly obey [`docs/uiRules.md`](./uiRules.md) and [`docs/chatAndAgentSystem.md`](./chatAndAgentSystem.md) (`UnifiedChatCard` + `globals.css` tokens only — zero ad-hoc card wrappers, custom borders, or separate visual designs).

---

## 2. Folder & File Structure

### A. Electron Main & Preload (`src/app/code/`)
```text
src/app/code/
├── electronBrowser/                 # Renderer HTML/Vite bootstrap (`workbench.html`, `main.tsx`, `desktopGuard.ts`)
├── electronPreload/                 # Context-isolated bridge (`index.ts`, `agentBridge.ts`, `ipcAllowlist.ts`)
└── electronMain/                    # 9 domain folders (zero legacy host/runtime/mcp/memory/session monoliths)
    ├── index.ts                     # Main entry, BrowserWindow bootstrap & lifecycle
    ├── dataDir.ts / logBootstrap.ts
    ├── agent/                       # Slot manager, worker client/entry/bridge/protocol, agentHostAdapter, nativeSlotProvider, quitGate
    ├── authentication/              # Casdoor auth/resources/management, workbenchScope & workspace APIs
    ├── bootstrap/                   # appLifecycle, bootLocalServer, processGuards, recoverableError, rendererStorage, workspaceBootstrap
    ├── browser/                     # Official Playwright browser backend & extension bridge (`external/`, `ipc.ts`, `settings.ts`)
    ├── collaboration/               # Collaboration runtime, workflows, storage & mounting
    ├── diagnostics/                 # crashpad, flightRecorder, incidentWriter, perfTrace, runtimeRecovery, stallWatchdog, auditLog
    ├── ipc/                         # Typed IPC handlers + `ipc/agent/` (`agentBridge.ts`, `streamTransport.ts`, `agentHostProxy.ts`, etc.)
    ├── localServer/                 # Local HTTP/SSE/WS harness server (`agentServer.ts`, streams, recovery tokens)
    └── window/                      # Native menus, mainWindow (titleBarStyle: hidden + titleBarOverlay), windowState, tray, zoom, analyzer, VS Code update (`update/`)
```

### B. Unified Agent Backend & Platform Domains (`src/app/platform/`)
```text
src/app/platform/                    # 8 cohesive platform domains (zero electronMain/Electron/React reverse imports inside agent/)
├── agent/                           # Unified Agent Backend (`@app/agent`, `@app/platformAgent`, `@app/agents/*`, `@app/sdk`)
│   ├── common/                      # Pure TypeScript contracts (`AgentHostDeps`), validation, agent protocol & intent
│   ├── browser/                     # Renderer-safe AgentClient
│   ├── node/
│   │   ├── agent/                   # agentHost, agentPrompt, sessionEvents, sessionTaskSync, facade/, feedback/, wiring
│   │   ├── brain/                   # Single Canonical Unified Brain (`BrainAgentController`, processors, goal, memory, evals, workflows)
│   │   ├── context/                 # codebaseIndexer, repoMap, promptBuilder, documents/, compaction, tokenCount
│   │   ├── extensions/              # Extension coordinator, manifests, compat adapters, presets, `bridge/`, `mcp/`, profile
│   │   ├── memory/                  # Memory stores & scoped persistence
│   │   ├── permissions/             # Declarative hooks, extension/folder policies, workbench scope
│   │   ├── process/                 # Worker/process services (`agentService`, `typertService`, connections, queues)
│   │   ├── providers/               # Model adapters, failover policy, routing bridge, server catalog, presets
│   │   ├── resources/               # Agents, skills, outputStyles, marketplace, statusline, workspace search & remote execution
│   │   ├── sandbox/                 # Windows native sandbox, subprocessSandbox, terminalSandbox, processTree
│   │   ├── sdk/                     # Tool SDK & safety schemas
│   │   ├── search/                  # Trigram index, bloomFilter, discoveryFrontier, ripgrepAdapter, searchEngine
│   │   ├── sessions/                # Session lifecycle, store, metadata, mediaLibrary, attachments, rewind snapshots
│   │   ├── subagents/               # browser/, common/, execution/, handoff/, orchestration/, search/, team/
│   │   └── tools/                   # Canonical Tool Packs & Safety Registry (ast, browser, debug, eval, fs, git, guard, hooks, ide, notebook, router, terminal, toolchain)
│   └── test/                        # Unified `node/` and `sdk/` tests cleanly isolated from production modules
├── authentication/                  # Shared auth permissions, OIDC & authorization services
├── environment/                     # product (`@app/product`), update (`@app/update`), log (`@app/logging*`), registry, types, sessions, rendererHost
├── extensions/                      # cordis, pluginHost, pluginSdk, capability bundles & MCP client
├── files/                           # Local FS, knowledge base, doc preview, zipReader, computeWorkerHost, workspaceTrust
├── integrations/                    # Calendar, Email & Collaboration protocols/coordinators/network
├── storage/                         # SQLite DatabaseSync storage, migrations, secrets & catalogs (`@app/storage`)
└── workspace/                       # LSP (`diagnosticsCollector`, `markerStore`, `serverManager`), terminal & color theme registries
```

### C. VS Code-Aligned UI & Contrib Domains (`src/app/`)
```text
src/app/
├── base/                            # Shared disposable, event, layout contracts (`common/`), sash/splitview CSS (`browser/`), typed IPC (`parts/ipc/`)
├── platform/                        # 8 cohesive platform domains (see §2B)
├── editor/                          # Workspace editor pane & tabs controller
└── workbench/
    ├── common/                      # Shared theme contract
    ├── services/                    # Theme services (`themes/`)
    ├── contrib/                     # 8 cohesive UI feature domains (`@app/*`), each organized cleanly with `test/` subfolders
    │   ├── chat/                    # conversation, markdown, memory, agentRpc, contract, state
    │   ├── editor/                  # Tiptap editor, extensions, styles
    │   ├── extensions/              # mcp, library, collaboration, auditCenter
    │   ├── files/                   # files & files/tree (FileTree)
    │   ├── settings/                # settings, models, account, billing, onboarding
    │   ├── terminal/                # VS Code-aligned terminal & localPty
    │   ├── ui/                      # primitives, dialogs, theme, locale, shared
    │   └── workbench/               # workbench, home, layout, modules, platform, runtime, shell, sidebar, slots
    └── browser/
        ├── App.tsx
        ├── components/    # GlobalConfirmHost, GlobalContextMenu, ErrorBoundary, StatusIndicator, shared/
        ├── app/           # AppShell, AppStatusBar, useAppShellRuntime, slotBridge, startupBoot
        ├── layout/        # IDELayout, IDELayoutContent, IDELayoutOverlays, StartupLayout, RightSidebar, navigationHistory
        ├── hooks/         # useAgentSession, useOptimisticNewSession, useExtensionAuditPanel
        ├── lib/           # agent/, files/, markdown/, notify/, platform/, runtime/, security/, stream/, telemetry/, ui/
        ├── locales/       # en-US.json
        ├── stores/        # sessionsStore, bridgeHealthStore, draftsPersistence, messageQueueStore
        └── styles/        # Centralized CSS tokens (`globals.css`, `tokens.css`, `modals.css`, `dropdown.css`, `scrollbars.css`)
```

---

## 3. Core System Notes & Verified Behaviors

1. **Official Browser Only (no custom browser)**:
   - **Playwright Browser Backend (`electronMain/browser/external/`)**: `BrowserSession` launches a persistent real Chromium/Chrome/Edge browser through Playwright (`channel: "chrome"`/`"msedge"` or the bundled Chromium) and drives tabs, snapshots, clicks, typing, scrolling, waits, JavaScript evaluation and screenshots. No browser extension is required. The optional local WebSocket bridge on 127.0.0.1:47823 and the bundled unpacked extension in `resources/extensions/ninide-browser-bridge` still exist; the extension ships with the built-in default port and token so it connects after install without manual setup.
   - **Tools (`src/app/platform/agent/node/tools/browser/`)**: Registers only `externalBrowser` (Playwright-driven real browser) and `chromeAgent` (official Playwright Chromium for unpacked-extension testing). The former built-in `WebContentsView` browser and its custom CDP tooling were removed.
   - **Sub-Agents (`src/app/platform/agent/node/subagents/browser/`)**: `external*` drives the Playwright browser; `extension*` inspects and tests unpacked Chrome extensions.
2. **SQLite Storage (`@app/storage`)**:
   - Uses Node's native `node:sqlite` (`DatabaseSync`) with migration tracking, backups, and `SettingsStore` / `WorkspaceCatalog` / `SessionCatalog` tables.
   - `permission.executionScope` is stored in `ninide-settings.sqlite` via `SettingsStore` (`src/app/platform/agent/node/tools/executionScope.ts`).
3. **Workspace & Session Lifecycle**:
   - `listWorkspaces()` in `src/app/platform/agent/node/permissions/workbenchScope.ts` reads strictly from the user-managed workspace registry (no auto-creation of default folders from disk session history).
   - `deleteSession()` in `src/app/platform/agent/node/sessions/sessionStore.ts` unlinks `.jsonl` files (with `listAllPiSessions()` fallback) and calls `invalidateSessionsCache()` so deleted sessions never reappear from cache.
4. **Execution Scope (`Project Only` vs `Full Desktop`)**:
   - Enforced at the Electron Main / Agent Host permission gate (`src/app/platform/agent/node/permissions/hookPermission.ts`), controllable from both the Status Bar (`AppStatusBar.tsx`) and `Settings → Security Center` with official `ConfirmDialog` confirmation.
5. **Official Electron Window Architecture (`electronMain/window/`)**:
   - Uses Electron's standard `BrowserWindow` with `titleBarStyle: "hidden"` and `titleBarOverlay` (`height: 32`, theme-synced via `window:set-titlebar-overlay` and zoom-scaled via `setScaledTitleBarOverlay`) instead of custom `frame: false` / `thickFrame: false` or JS edge-resize hacks.
   - `windowState.ts` persists `{ x, y, width, height, isMaximized }` in `userData/windowState.json` clamped to `screen.getDisplayMatching(...).workArea`.
   - The integrated React `TitleBar` (`chrome.css`) reserves native control space via official Chromium `env(titlebar-area-x)` / `env(titlebar-area-width)` and CSS `-webkit-app-region: drag` / `no-drag` with zero duplicate window buttons.
   - Linux compatibility: relies on Electron's native CSD support for `titleBarOverlay`; on X11 window managers that ignore client-side decorations/overlay, `setTitleBarOverlay` fails safely and window actions fall back to the `Window` application menu and WM frame.
6. **Two-Layer Software Separation & Swappable Agent Slot (`src/app/platform/agent/` + `electronMain/agent/`)**:
   - **Independent Main Software (`electronMain/agent/slotManager.ts`, `ipc/agentSlot.ts`, `platform/agent/common/agentSlot.ts`)**: Electron Main and React Workbench communicate with an active provider strictly through the neutral `IAgentRuntimeProvider` / `AgentSlotRegistry` slot. Booting with `APP_AGENT_DISABLED=1` or detaching the slot (`selectProvider(null)`) keeps windows, files, editor, terminal, Chromium tabs, LSP, and settings functional without loading `agentHost`.
   - **Decoupled Backend Architecture (`src/app/platform/agent/`)**: Agent runtime & tools run cleanly via `AgentHostDeps` ports (`agentHostAdapter.ts` wired in `electronMain/agent/`) with zero direct `electron`, `react`, `casdoor`, or `electronMain/` reverse imports, enforced by `scripts/checkAgentBoundary.ts`.
   - **Pre-Bundled Built-in Adapter (`electronMain/agent/nativeSlotProvider.ts`)**: Wraps `BrainAgentController` / `agentHost` behind `IAgentRuntimeProvider`.

---

## 4. Strict Plain, Hyphen-Free & Brand-Agnostic Naming Rule (MANDATORY)

Following Microsoft VS Code's source architecture (`src/vs/`):

1. **Zero Hyphens, Underscores, Digits, or Brand Names in Folders, Files & Aliases (STRICT):**
   - **NEVER** use hyphens (`-`), underscores (`_`), numbers (`0-9`), extra dots (`.`), or product/brand names inside **ANY** folder name, file name, or `@app/*` TypeScript path alias (`build/tsconfigPackageBase.json`). Always use plain VS Code camelCase reflecting engineering responsibility (`agent/`, `brain/`, `files/`, `filesTree/`, `fileUtils.ts`, `settings.ts`, `@app/platform/files/fileUtils`). Only standard tooling extensions (`package.json`, `.test.ts`, `.test.tsx`, `.d.ts`, `.module.css`) are exempt from the single-dot rule.
2. **Single Source of Truth for Brand Metadata (`product.json`):**
   - All brand identity values (`nameShort`, `nameLong`, `applicationName`, `dataFolderName`, `win32MutexName`, icons, protocols, and UI display branding) MUST live exclusively in the centralized product manifest ([`product.json`](../product.json) / central product service) and be rendered/resolved from there — never hardcoded across individual source files or documentation filenames.

---

## 5. Strict Official-First Code, Modularity & Post-Test Cleanliness (MANDATORY)

Every agent and contributor working on this codebase MUST comply with these structural rules without exception:

1. **Official Libraries & APIs First (Avoid Custom Code):**
   - Before writing any helper, parser, file/archive handler, cache, lock, UI overlay, or editor feature, inspect existing dependencies (`package.json`) and official Node/Electron/React/TypeScript/VS Code/`monaco-editor`/`@earendil-works/pi-coding-agent` APIs.
   - Always prefer official APIs and battle-tested packages over custom implementations. Project-written code is allowed ONLY for product logic where no official package/API provides the capability cleanly.
2. **Process-Based Modular Structure (`<= 800` LOC Hard Limit):**
   - **Never** create oversized single files of `800`, `900`, `1,000`, or `2,000+` lines.
   - Break distinct processes into a clean folder containing small, single-responsibility TypeScript modules (`< 350` lines recommended; strictly `<= 800` lines enforced repo-wide by `scripts/checkArchitecture.ts`) joined cleanly through TypeScript ES imports so behavior remains identical with higher reliability and fewer regressions.
   - Whenever modifying a pre-existing legacy file that exceeds the budget, decompose its responsibilities into sub-modules rather than growing it.
3. **Mandatory Temporary Test Cleanup:**
   - Any temporary test files, mock outputs, scratch probes, or verification fixtures created while testing MUST be deleted before task completion. Keep only permanent automated tests inside dedicated `test/` folders.

---

## 6. Mandatory UI Watermark System (STRICT — Applies to All Empty & Idle Surfaces)

Every empty, idle, or zero-data workbench surface across the application MUST render the single-source VS Code-aligned watermark instead of bare unbranded placeholder text or duplicate logo markup:

1. **Single-Source Primitive & Controller (`@app/primitives`):**
   - Use **`WorkbenchWatermark`** ([`WorkbenchWatermark.tsx`](../src/app/workbench/contrib/ui/primitives/src/components/WorkbenchWatermark.tsx)) backed by [`watermarkEntries.ts`](../src/app/workbench/contrib/ui/primitives/src/controller/watermarkEntries.ts) and [`Watermark.module.css`](../src/app/workbench/contrib/ui/primitives/src/styles/Watermark.module.css) for all React views.
   - For vanilla DOM VS Code workbench views (such as [`TerminalTabbedView`](../src/app/workbench/contrib/terminal/browser/terminalTabbedView.ts)), render the symmetrical `.vscode-terminal-watermark` layer using the identical monochrome SVG brand geometry, `@app/product` label, and `--wb-watermark-*` CSS variables.
2. **Centralized Theme Parity Tokens (`--wb-watermark-*`):**
   - All watermark foregrounds, subtle glyph opacity, and shortcut keycap pills (`<kbd>`) MUST come strictly from `--wb-watermark-fg`, `--wb-watermark-title-fg`, `--wb-watermark-label-fg`, `--wb-watermark-keycap-bg`, `--wb-watermark-keycap-fg`, and `--wb-watermark-glyph-opacity` defined in `src/app/workbench/browser/styles/globals.css` with automatic Day Mode and Dark Mode parity.
   - Brand text is resolved exclusively via `product.nameShort` (`@app/product`), never hardcoded, and watermark elements MUST stay strictly borderless (`border: none`).
3. **Mandatory Full-Source Surface Coverage:**
   - **Startup / Home:** Non-interactive ambient watermark backdrop (`surface="startup"`, `backdrop`) in `StartupLayout.tsx`.
   - **Conversation / Chat Empty State:** `ChatViewEmptyState.tsx` (`surface="chat"`, `showShortcuts`).
   - **Workspace Editor / Diff / Previews:** `WorkspaceEditorPane.tsx` empty diff/fallback views & `PlaceholderPage.tsx` empty states (`surface="editor" | "panel"`).
   - **Bottom Integrated Terminal:** Empty/pre-attach state in `TerminalTabbedView.ts` (`.vscode-terminal-watermark`).
   - **Right Sidebar, Side Panel & Changes Review:** All zero-data branches in `RightSidebar.tsx`, `RightSymbolsPanel.tsx`, `RightPlanPanel.tsx`, `RightChangesPanel.tsx`, `sidepanel/content.tsx`, and `SessionChangesReviewPanel.tsx`.
   - **Future UI Rule:** Any new page, sidebar, editor pane, drawer, or panel added in the future MUST use `WorkbenchWatermark` for its empty/idle state (`loading === false` with 0 items) and `Skeleton` / `SkeletonCard` while `loading === true`.

---

## 7. Mandatory Pre-Push Build, CI & Windows Installer Verification Gate (`.github/workflows/build-windows.yml` Parity)

Because pushes to `main`/`master` automatically trigger [`.github/workflows/build-windows.yml`](../.github/workflows/build-windows.yml) (`npm ci` -> `npm run typecheck` -> Rust `sandbox`/`indexer` -> `buildMain` -> `build:renderer` -> Inno Setup `.exe`), **every agent modifying code, dependencies, or tests MUST run the full local parity check before declaring work ready to commit or push** — never rely on a single partial `tsconfig` check:

1. **Lockfile Sync for `npm ci`:** Whenever adding or updating any package in `package.json`, ensure `package-lock.json` is updated and committed together so `npm ci --no-audit --no-fund` succeeds cleanly in CI.
2. **All Five TypeScript Projects (`npm run typecheck`) — MANDATORY:**
   - Run the complete root and process typechecks, **including unit tests**:
     - `tsc --noEmit` (root tsconfig covering `test/` files — note that running only `tsconfig.renderer.json` misses test-only TS regressions such as `TS2322` / `TS2741`!)
     - `tsc -p src/app/code/tsconfig.json --noEmit` (Electron Main)
     - `tsc -p src/app/code/tsconfig.preload.json --noEmit` (Preload)
     - `tsc -p src/app/code/tsconfig.worker.json --noEmit` (Agent Worker)
     - `tsc -p src/app/code/tsconfig.renderer.json --noEmit` (Renderer)
3. **Architecture, Token & UI Boundary Gates:**
   - `node --experimental-strip-types scripts/checkArchitecture.ts` (`<= 800` LOC budget)
   - `node --experimental-strip-types scripts/verifyUiBoundaries.ts` (`0` boundary errors)
   - Run affected Vitest suites including [`windowState.test.ts`](../src/app/code/electronMain/window/test/windowState.test.ts) whenever touching `mainWindow.ts`, `zoom.ts`, `workbench.html`, or `workbench.css` (zero inline `#hex` color literals or custom splash loaders).
4. **Main + Preload + Worker + Renderer Build Parity:**
   - `node --experimental-strip-types scripts/buildMain.ts`
   - `npm run build:renderer` (`scripts/buildRenderer.ts`)
5. **Post-Push CI Verification:** After pushing to GitHub, inspect the workflow run status (`Build Ninsor Windows Installer (Inno Setup)`) and treat any failing CI step as top-priority remediation until `.exe` artifact generation passes.

