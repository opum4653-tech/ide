# NinIDE — System Core Architecture & Folder/File Structure

## 1. High-Level Process Architecture

NinIDE follows a strict multi-process Electron + VS Code-inspired layered architecture mapped under `src/ninide/`:

1. **Electron Main Process (`src/ninide/code/electronMain/`)**:
   - Owns window lifecycle (`window/`), MCP & connector governance (`mcp/`), IPC routing (`ipc/`), SQLite persistence (`@ninide/storage`), Agent Host & Sub-Agent orchestration (`host/`), Chromium `WebContentsView` + CDP browser engine (`browser/`), Casdoor auth, security/permission enforcement, audit logging, and capability execution.
2. **Preload Bridge (`src/ninide/code/electronPreload/`)**:
   - Exposes a context-isolated `electronAPI`; the agent API is implemented in `agentBridge.ts` and routes through the shared invoke/event allowlists and bridge-health handling. Renderer code never imports Node/Electron internals directly.
3. **Runtime & Shared Packages (`packages/`)**:
   - Modular TypeScript workspace packages (`@ninide/*`) shared across Main, Agent Host, and Renderer.
4. **Renderer & VS Code-Aligned UI (`src/ninide/{base,platform,editor,workbench}/`)**:
   - React + TypeScript workbench layered into `base/`, `platform/`, `editor/`, `workbench/browser/` shell + hooks + stores + token styles, and `workbench/contrib/` UI packages (`@ninide/ui-*`).
   - **Strict UI & Chat Card Rules (`docs/uiRules.md`):** ALL Chat Page cards, Sub-Agent cards, Browser controls, borders, radii, scrollbars, dialogs, and theme tokens MUST strictly obey [`docs/uiRules.md`](./uiRules.md) (`UnifiedChatCard` + `globals.css` tokens only — zero ad-hoc card wrappers, custom borders, or separate visual designs).

---

## 2. Folder & File Structure

### A. Electron Main & Preload (`src/ninide/code/`)
```text
src/ninide/code/
├── electronBrowser/                 # Renderer HTML/Vite bootstrap (`workbench.html`, `main.tsx`, `desktopGuard.ts`)
├── electronPreload/                 # Context-isolated bridge (`index.ts`, `agentBridge.ts`, `ipcAllowlist.ts`)
└── electronMain/
    ├── index.ts                     # Main entry, BrowserWindow bootstrap & lifecycle
    ├── dataDir.ts / logBootstrap.ts
    ├── window/                      # Native menus, mainWindow, tray, zoom, notifications, autoUpdater
    ├── mcp/                         # Connectors, MCP authorization, governance & server adapters
    ├── browser/                     # Official Chromium WebContentsView + CDP 1.3 engine & lock overlay
    │   ├── service.ts / serviceNavigation.ts / serviceTabs.ts / serviceAgent.ts
    │   ├── viewManager.ts / lockOverlay.ts / overlayTemplate.ts
    │   ├── cdp.ts / cdpInput.ts / cdpInspect.ts
    │   ├── inspector.ts / inspectorDom.ts / inspectorSource.ts / inspectorNetwork.ts
    │   └── automation*.ts / emulation.ts / profiles.ts / redaction.ts / reviewAudit.ts / security.ts / storage.ts / tab*.ts / ipc.ts
    ├── host/
    │   ├── agent/                   # Main Agent controller and its supporting systems
    │   │   ├── mainAgent/           # agentHost.ts, prompt/runtime, and core state
    │   │   ├── subagents/           # browser/, execution/, search/, orchestration/, shared runtime
    │   │   ├── sessions/            # Session store, lifecycle, rewind, and projection
    │   │   ├── context/             # Prompt context, documents, and tokenization
    │   │   ├── tools/               # Browser, filesystem, AST, Git, terminal, and other tool packs
    │   │   ├── permissions/         # Agent execution and workspace permission policy
    │   │   ├── providers/           # Model/provider policy and DeepSeek runtime
    │   │   ├── plugins/             # Agent plugin runtime and profile integration
    │   │   ├── composition/         # Host assembly, dependency wiring, lifecycle, and facades
    │   │   └── ipc/                 # Agent-specific Electron IPC handlers and host proxy
    │   ├── core/                    # Agent hooks, execution scope, core plugin, and stream transport
    │   ├── bridges/                 # TypeScript permission and model-routing adapters
    │   ├── pi/                      # Pi SDK factories, manifests, compatibility registry, telemetry & session runtime
    │   ├── plugins/ / presets/      # Host plugin utilities and agent preset handling
    │   ├── workspace/               # Workspace search, profile module/artifact resolution, progress runs
    │   ├── piBridge/ / piResources/
    │   └── ...
    └── audit/ automation/ bootstrap/ casdoor/ collaboration/ deepseek/ diagnostics/ enterprise/ harness/ ipc/ lsp/ memory/ observability/ runtime/ security/ session/ storage/ worker/ workspace/
    └── audit/ automation/ bootstrap/ casdoor/ collaboration/ deepseek/ diagnostics/ enterprise/ harness/ ipc/ lsp/ memory/ observability/ runtime/ security/ session/ storage/ worker/ workspace/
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

### C. VS Code-Aligned UI & Renderer (`src/ninide/`)
```text
src/ninide/
├── base/            # Shared disposable, event, layout contracts (`common/`), sash/splitview CSS (`browser/`), typed IPC (`parts/ipc/`)
├── platform/        # Reusable platform contracts (`agent/`, `lsp/`, `registry/`, `rendererHost/`, `terminal/`, `theme/`)
│   └── agent/       # Shared IPC contracts (`common/`) and typed renderer AgentClient (`browser/`)
├── editor/          # Workspace editor pane & tabs controller
└── workbench/
    ├── common/      # Shared theme contract
    ├── services/    # Theme services (`themes/`)
    ├── contrib/     # 35 modular UI domain packages (`@ninide/ui-*`), each structured as `src/{controller,components,styles,types}/`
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
2. **SQLite Storage (`@ninide/storage`)**:
   - Uses Node's native `node:sqlite` (`DatabaseSync`) with migration tracking, backups, and `SettingsStore` / `WorkspaceCatalog` / `SessionCatalog` tables.
   - `permission.executionScope` is stored in `ninide-settings.sqlite` via `SettingsStore` (`host/core/executionScope.ts`).
3. **Workspace & Session Lifecycle**:
   - `listWorkspaces()` in `host/agent/permissions/workbenchScope.ts` reads strictly from the user-managed workspace registry (no auto-creation of default folders from disk session history).
   - `deleteSession()` in `host/agent/sessions/sessionStore.ts` unlinks `.jsonl` files (with `listAllPiSessions()` fallback) and calls `invalidateSessionsCache()` so deleted sessions never reappear from cache.
4. **Execution Scope (`Project Only` vs `Full Desktop`)**:
   - Enforced at the Electron Main / Agent Host permission gate (`host/agent/permissions/hookPermission.ts`), controllable from both the Status Bar (`AppStatusBar.tsx`) and `Settings → Security Center` with official `ConfirmDialog` confirmation.
