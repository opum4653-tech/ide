# NinIDE — System Core Architecture & Folder/File Structure

> **Master Documentation Index:** See [`docs/README.md`](./README.md) and [`docs/UNIFIED_BRAIN_A_TO_Z.md`](./UNIFIED_BRAIN_A_TO_Z.md) before modifying Brain, Tool, Memory, Orchestration, or Security subsystems.
> **Core Architectural Invariant:** Ninsor maintains **ONE canonical Brain (`host/agent/brain/`)**, one canonical Tool Registry (`host/agent/tools/`), and one canonical owner per responsibility — never parallel Brains or duplicate stores.

## 1. High-Level Process Architecture

NinIDE follows a strict multi-process Electron + VS Code-inspired layered architecture mapped under `src/app/`:

1. **Electron Main Process (`src/app/code/electronMain/`)**:
   - Owns window lifecycle (`window/`), MCP & connector governance (`mcp/`), IPC routing (`ipc/`), SQLite persistence (`@app/storage`), Agent Host & Sub-Agent orchestration (`host/`), Chromium `WebContentsView` + CDP browser engine (`browser/`), Casdoor auth, security/permission enforcement, audit logging, and capability execution.
2. **Preload Bridge (`src/app/code/electronPreload/`)**:
   - Exposes a context-isolated `electronAPI`; the agent API is implemented in `agentBridge.ts` and routes through the shared invoke/event allowlists and bridge-health handling. Renderer code never imports Node/Electron internals directly.
3. **Runtime & Shared Packages (`packages/`)**:
   - Modular TypeScript workspace packages (`@app/*`) shared across Main, Agent Host, and Renderer.
4. **Renderer & VS Code-Aligned UI (`src/app/{base,platform,editor,workbench}/`)**:
   - React + TypeScript workbench layered into `base/`, `platform/`, `editor/`, `workbench/browser/` shell + hooks + stores + token styles, and `workbench/contrib/` UI packages (`@app/ui-*`).
   - **Strict UI & Chat Card Rules (`docs/uiRules.md` & `docs/chatAndAgentSystem.md`):** ALL Chat Page cards, Sub-Agent cards, Browser controls, borders, radii, scrollbars, dialogs, and theme tokens MUST strictly obey [`docs/uiRules.md`](./uiRules.md) and [`docs/chatAndAgentSystem.md`](./chatAndAgentSystem.md) (`UnifiedChatCard` + `globals.css` tokens only — zero ad-hoc card wrappers, custom borders, or separate visual designs).

---

## 2. Folder & File Structure

### A. Electron Main & Preload (`src/app/code/`)
```text
src/app/code/
├── electronBrowser/                 # Renderer HTML/Vite bootstrap (`workbench.html`, `main.tsx`, `desktopGuard.ts`)
├── electronPreload/                 # Context-isolated bridge (`index.ts`, `agentBridge.ts`, `ipcAllowlist.ts`)
└── electronMain/
    ├── index.ts                     # Main entry, BrowserWindow bootstrap & lifecycle
    ├── dataDir.ts / logBootstrap.ts
    ├── window/                      # Native menus, mainWindow (titleBarStyle: hidden + titleBarOverlay), windowState, tray, zoom, notifications, autoUpdater
    ├── mcp/                         # Connectors, MCP authorization, governance & server adapters
    ├── browser/                     # Official Chromium WebContentsView + CDP 1.3 engine & lock overlay
    │   ├── service.ts / serviceNavigation.ts / serviceTabs.ts / serviceAgent.ts
    │   ├── viewManager.ts / lockOverlay.ts / overlayTemplate.ts
    │   ├── cdp.ts / cdpInput.ts / cdpInspect.ts
    │   ├── inspector.ts / inspectorDom.ts / inspectorSource.ts / inspectorNetwork.ts
    │   └── automation*.ts / emulation.ts / profiles.ts / redaction.ts / reviewAudit.ts / security.ts / storage.ts / tab*.ts / ipc.ts
    ├── host/
    │   ├── agent/                   # Main Agent controller and its supporting systems
    │   │   ├── brain/               # Single Canonical Unified Brain (`BrainAgentController`, processors, goal, memory, evals, workflows)
    │   │   ├── mainAgent/           # agentHost.ts, prompt/runtime, and core state
    │   │   ├── subagents/           # browser/, execution/, search/, orchestration/, shared runtime
    │   │   ├── sessions/            # Session store, lifecycle, rewind, and projection
    │   │   ├── context/             # Prompt context, documents, and tokenization
    │   │   ├── tools/               # Canonical Tool Packs & Safety Registry (browser, fs, ast, git, toolchain, debug, workflow, memory)
    │   │   ├── permissions/         # Agent execution and workspace permission policy
    │   │   ├── providers/           # Model/provider policy, failover & DeepSeek runtime
    │   │   ├── plugins/             # Agent plugin runtime and profile integration
    │   │   ├── composition/         # Host assembly, dependency wiring, lifecycle, and facades
    │   │   └── ipc/                 # Agent-specific Electron IPC handlers and host proxy
    │   ├── core/                    # Agent hooks, execution scope, core plugin, and stream transport
    │   ├── bridges/                 # TypeScript permission and model-routing adapters
    │   ├── pi/                      # Pi SDK factories, manifests, compatibility registry, telemetry & session runtime
    │   ├── plugins/ / presets/      # Host plugin utilities and agent preset handling
    │   ├── workspace/               # Workspace search, profile module/artifact resolution, progress runs
    │   ├── piBridge/ / piResources/
    │   └── audit/ automation/ bootstrap/ casdoor/ collaboration/ deepseek/ diagnostics/ enterprise/ harness/ ipc/ lsp/ memory/ observability/ runtime/ security/ session/ storage/ worker/ workspace/
```

### B. Workspace Packages (`packages/`)
```text
packages/
├── auth/            # casdoor/, permission/
├── bundle/          # base/
├── capability/      # authorization/, calendar/, email/, folderTrust/, mcpClient/
├── collaboration/   # coordinator/, evidence/, inbox/, network/, policy/, protocol/, room/, task/
├── core/            # loggingMain/, loggingRenderer/, session/
├── fs/              # local/
├── runtime/         # cordis/, dshCore/, pluginHost/, pluginSdk/, storage/ (`node:sqlite` DatabaseSync)
├── shared/          # filesKb/, loggingShared/, types/
└── team/            # team/
```

### C. VS Code-Aligned UI & Renderer (`src/app/`)
```text
src/app/
├── base/            # Shared disposable, event, layout contracts (`common/`), sash/splitview CSS (`browser/`), typed IPC (`parts/ipc/`)
├── platform/        # Reusable platform contracts (`agent/`, `lsp/`, `registry/`, `rendererHost/`, `terminal/`, `theme/`)
│   └── agent/       # Shared IPC contracts (`common/`) and typed renderer AgentClient (`browser/`)
├── editor/          # Workspace editor pane & tabs controller
└── workbench/
    ├── common/      # Shared theme contract
    ├── services/    # Theme services (`themes/`)
    ├── contrib/     # 35 modular UI domain packages (`@app/ui-*`), each structured as `src/{controller,components,styles,types}/`
    │   ├── conversation/  # ChatView, Composer, UnifiedChatCard, InlineDiffCard, TurnMinimap
    │   ├── workbench/     # Organized into `src/components/{browser,preview,pickers,workspace}/`
    │   ├── dialogs/       # ConfirmDialog, FolderTrustDialog, ModalShell (@radix-ui/react-dialog)
    │   ├── primitives/    # Modal, Tooltip, DropdownMenu, Skeleton, Toast & icon primitives
    │   └── ...            # account, auditCenter, automation, billing, collaboration, editor, experts, files, filesTree, home, layout, library, locale, markdown, mcp, memory, modules, onboarding, settings, shell, sidebar, slots, state, terminal, theme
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

1. **Browser 3-Layer Separation**:
   - **Shared Chromium Engine (`electronMain/browser/`)**: Serves both user manual tabs (`user`/`ephemeral` profiles) and the isolated Browser Sub-Agent (`agent` profile) using Electron 44 `WebContentsView` + CDP 1.3.
   - **Pure Tools & MCP Bridge (`host/agent/tools/browser/`)**: Exposes stateless tool schemas (`schemasCore`, `schemasExtras`, `schemasDev`), registry dispatcher, and `createBrowserMcpExporter`.
   - **Browser Sub-Agent Brain (`host/agent/subagents/browser/`)**: Runs an autonomous Pi child `AgentSession` via `browserAgent`, enforcing overlay viewport lock, visual SVG mouse cursor animations, and guaranteed pre-dispose unlock release (`finalizeChildAgentSession`).
2. **SQLite Storage (`@app/storage`)**:
   - Uses Node's native `node:sqlite` (`DatabaseSync`) with migration tracking, backups, and `SettingsStore` / `WorkspaceCatalog` / `SessionCatalog` tables.
   - `permission.executionScope` is stored in `ninide-settings.sqlite` via `SettingsStore` (`host/core/executionScope.ts`).
3. **Workspace & Session Lifecycle**:
   - `listWorkspaces()` in `host/agent/permissions/workbenchScope.ts` reads strictly from the user-managed workspace registry (no auto-creation of default folders from disk session history).
   - `deleteSession()` in `host/agent/sessions/sessionStore.ts` unlinks `.jsonl` files (with `listAllPiSessions()` fallback) and calls `invalidateSessionsCache()` so deleted sessions never reappear from cache.
4. **Execution Scope (`Project Only` vs `Full Desktop`)**:
   - Enforced at the Electron Main / Agent Host permission gate (`host/agent/permissions/hookPermission.ts`), controllable from both the Status Bar (`AppStatusBar.tsx`) and `Settings → Security Center` with official `ConfirmDialog` confirmation.
5. **Official Electron Window Architecture (`electronMain/window/`)**:
   - Uses Electron's standard `BrowserWindow` with `titleBarStyle: "hidden"` and `titleBarOverlay` (`height: 32`, theme-synced via `window:set-titlebar-overlay` and zoom-scaled via `setScaledTitleBarOverlay`) instead of custom `frame: false` / `thickFrame: false` or JS edge-resize hacks.
   - `windowState.ts` persists `{ x, y, width, height, isMaximized }` in `userData/windowState.json` clamped to `screen.getDisplayMatching(...).workArea`.
   - The integrated React `TitleBar` (`chrome.css`) reserves native control space via official Chromium `env(titlebar-area-x)` / `env(titlebar-area-width)` and CSS `-webkit-app-region: drag` / `no-drag` with zero duplicate window buttons.
   - Linux compatibility: relies on Electron's native CSD support for `titleBarOverlay`; on X11 window managers that ignore client-side decorations/overlay, `setTitleBarOverlay` fails safely and window actions fall back to the `Window` application menu and WM frame.

---

## 4. Strict Brand-Agnostic Naming & Centralized Product Identity Rule (MANDATORY)

Following Microsoft VS Code's source architecture:

1. **Responsibility-Based Names Only (No Brand Names in Files, Folders, or Packages):**
   - Every **new** file name, folder name, package name, and internal symbol MUST reflect its engineering responsibility (`agent/`, `brain/`, `sandbox/`, `workbench/`, `storage/`, `paths.ts`, `terminal.ts`, `settings.ts`) — **NEVER** embed a product/brand name (e.g. `ninide`, `NinIDE`, or any future brand) in file names, folder names, or package names.
2. **Single Source of Truth for Brand Metadata (`product.json`):**
   - All brand identity values (`nameShort`, `nameLong`, `applicationName`, `dataFolderName`, `win32MutexName`, icons, protocols, and UI display branding) MUST live exclusively in the centralized product manifest ([`product.json`](../product.json) / central product service) and be rendered/resolved from there — never hardcoded across individual source files or documentation filenames.
3. **Legacy Paths Policy:**
   - Pre-existing legacy directories/packages (such as `src/app/` and `@app/*`) are preserved as-is to avoid disruptive mass renames; only minimal, surgical updates are permitted on existing structures, while **all new files, folders, and packages** must strictly obey this brand-agnostic naming rule.
