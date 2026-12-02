# NinIDE — System Core Architecture & Folder/File Structure

## 1. High-Level Process Architecture

NinIDE follows a strict multi-process Electron + VS Code-inspired layered architecture:

1. **Electron Main Process (`electron/main/`)**:
   - Owns window lifecycle, IPC routing, SQLite persistence (`@ninide/storage`), Agent Host orchestration, security/permission enforcement, Casdoor auth, audit logging, and capability execution.
2. **Preload Bridge (`electron/preload/`)**:
   - Exposes a typed, context-isolated `electronAPI` (`invoke` / `on`) to the renderer; renderer code never imports Node/Electron internals directly.
3. **Runtime & Shared Packages (`packages/`)**:
   - Modular workspace packages (`@ninide/*`) shared across Main, Agent Host, and Renderer.
4. **Renderer & VS Code-Aligned UI (`src/ninide/` + `src/`)**:
   - React + TypeScript workbench layered into `base/`, `platform/`, `workbench/ui/ninide-ui-*` packages, and `src/features/app/` shell composition.

---

## 2. Folder & File Structure

### A. Electron Main & Preload (`electron/`)
```text
electron/
├── preload/                        # Context-isolated preload bridge (dist/preload/index.cjs)
└── main/
    ├── index.ts                    # Main entry, BrowserWindow, app lifecycle
    ├── app-menu.ts                 # Native application menu (editMenu, window roles)
    ├── agent/                      # Agent Host lifecycle & session/workspace engine
    │   ├── agent-host.ts           # Main-process Agent Host facade
    │   ├── agent-permission-bridge.ts # Permission mode & rule bridge (@ninide/auth-permission)
    │   ├── execution-scope.ts      # SQLite-backed Project Only vs Full Desktop scope enforcement
    │   ├── extensions/             # Agent extensions loader
    │   ├── host-modules/           # Core host modules:
    │   │   ├── _cache.ts           # Session list cache + invalidateSessionsCache()
    │   │   ├── hook-permission.ts  # Tool execution permission & execution-scope gate
    │   │   ├── session-metadata.ts # listSessions(), pin/archive/expert metadata
    │   │   ├── session-metadata-store.ts # SQLite-backed SettingsStore for session metadata
    │   │   ├── session-store.ts    # loadSession, renameSession, deleteSession (disk + cache)
    │   │   └── workbench-scope.ts  # Workspace registry projection & CRUD (no auto-seeding)
    │   ├── marketplace/            # Plugin/skill marketplace integration
    │   ├── pi-bridge/              # Pi runtime bridge
    │   └── pi-resources/           # Skills, prompts, memory resources
    ├── audit/                      # Audit log writers & bridges
    ├── automation/                 # Scheduled/cron automation runner
    ├── bootstrap/                  # Startup initialization
    ├── casdoor/                    # Casdoor OAuth/OIDC, RBAC, webhooks, audit
    ├── collaboration/              # Multi-agent room/coordinator runtime
    ├── deepseek/                   # DeepSeek/Cordis runtime & workspace registry
    ├── enterprise/                 # Enterprise policy & controls
    ├── harness/                    # Dev/test harness server
    ├── ipc/                        # Typed IPC handlers:
    │   ├── index.ts                # Core IPC registration
    │   ├── permission.ts           # permission_list, permission_save, permission:get-scope, permission:set-scope
    │   ├── sessions.ts             # sessions:list, delete, rename, pin, archive
    │   ├── storage.ts              # Storage metrics & SQLite health IPC
    │   ├── workspace.ts            # workspace:list, create, rename, delete, reorder
    │   └── validation.ts           # Strict payload validators
    ├── memory/                     # Persistent agent memory subsystem
    ├── observability/              # Structured logging & telemetry
    ├── runtime/                    # Host runtime process management
    ├── security/                   # Sandboxing & origin/path guards
    ├── session/                    # Session attachment store
    └── storage/                    # Main-process storage helpers
```

### B. Workspace Packages (`packages/`)
```text
packages/
├── auth/
│   ├── ninide-casdoor/             # Casdoor auth client & token management
│   ├── ninide-permission/          # Permission rule evaluator (allow/deny/ask)
│   └── ninide-policy/              # Policy enforcement helpers
├── bundle/
│   └── ninide-base/                # Core bundle helpers
├── capability/
│   ├── ninide-authorization/       # Capability authorization checks
│   ├── ninide-calendar/            # Calendar capability
│   ├── ninide-email/               # Email capability
│   ├── ninide-folder-trust/        # Folder trust persistence & handlers
│   └── ninide-mcp-client/          # MCP server client & transport
├── collaboration/                  # Multi-agent coordinator, evidence, inbox, network, policy, protocol, room, task
├── core/
│   ├── ninide-logging-main/        # Main-process logger
│   ├── ninide-logging-renderer/    # Renderer logger
│   └── ninide-session/             # Core session primitives
├── fs/
│   └── ninide-fs-local/            # Local filesystem abstraction
├── runtime/
│   ├── ninide-cordis/              # Cordis plugin/service container
│   ├── ninide-dsh-core/            # DeepSeek host core & workspace registry
│   ├── ninide-host-runtime/        # Host process RPC & permissions client
│   ├── ninide-plugin-host/         # Plugin host & bundle manifest loader
│   ├── ninide-plugin-sdk/          # Plugin SDK contracts
│   └── ninide-storage/             # Official SQLite (`node:sqlite` DatabaseSync) storage engine:
│                                   # SqliteDriver, SettingsStore, SettingsRegistry, WorkspaceCatalog,
│                                   # SessionCatalog, ApprovalCatalog, McpRegistry, TaskCatalog, etc.
├── shared/                         # error-codes, files-kb, logging-shared, types
└── team/
    └── ninide-team/                # Team workspace & member models
```

### C. VS Code-Aligned UI & Renderer (`src/ninide/` & `src/`)
```text
src/
├── ninide/
│   ├── base/common/                # Shared base utilities
│   ├── platform/renderer-host/     # Renderer platform host
│   └── workbench/ui/               # Modular UI packages (@ninide/ui-*):
│       ├── ninide-ui-contract/     # Typed IPC client (`pi-client.ts`), ExecutionScope, WorkspaceInfo
│       ├── ninide-ui-conversation/ # ChatView, Composer (single-line ellipsis toolbar), TurnMinimap
│       ├── ninide-ui-dialogs/      # ConfirmDialog, FolderTrustDialog, ModalShell (@radix-ui/react-dialog)
│       ├── ninide-ui-permission/   # FolderTrustPanel, PermissionInlineCard
│       ├── ninide-ui-primitives/   # Modal (@radix-ui/react-dialog), DropdownMenu (@radix-ui/react-popover), Skeleton
│       ├── ninide-ui-settings/     # SettingsSections (Security Center + Execution Scope)
│       ├── ninide-ui-shell/        # StatusBar, shell layout slots
│       ├── ninide-ui-sidebar/      # Sidebar (Workspace groups, SessionRow, context menus, SubagentIndicator)
│       └── ...                     # account, audit-center, automation, billing, editor, files, theme, workbench
├── components/
│   └── GlobalContextMenu.tsx       # Text edit context menu (active only on editable inputs or selected text)
├── features/app/
│   ├── AppShell.tsx                # Root workbench shell
│   ├── AppStatusBar.tsx            # Bottom status bar (Bridge, Agent, Execution Scope pill, Theme)
│   ├── types.ts                    # AppShellRuntime & navigation contracts
│   └── useAppShellRuntime.ts       # Startup, session/workspace hydration, event wiring
├── stores/                         # Zustand stores (sessions-store, session-store, bridge-health-store)
└── styles/                         # Theme tokens & workbench stylesheets (globals.css, sidebar-menus.css)
```

---

## 3. Core System Notes & Verified Behaviors

1. **SQLite Storage (`@ninide/storage`)**:
   - Uses Node's native `node:sqlite` (`DatabaseSync`) with migration tracking, backups, and `SettingsStore` / `WorkspaceCatalog` / `SessionCatalog` tables.
   - `permission.executionScope` is stored in `ninide-settings.sqlite` via `SettingsStore` (`electron/main/agent/execution-scope.ts`).
2. **Workspace & Session Lifecycle**:
   - `listWorkspaces()` in `electron/main/agent/host-modules/workbench-scope.ts` reads strictly from the user-managed workspace registry (no auto-creation of default folders from disk session history).
   - `deleteSession()` in `electron/main/agent/host-modules/session-store.ts` unlinks `.jsonl` files (with `listAllPiSessions()` fallback) and calls `invalidateSessionsCache()` so deleted sessions never reappear from cache.
3. **Execution Scope (`Project Only` vs `Full Desktop`)**:
   - Enforced at the Electron Main / Agent Host permission gate (`hook-permission.ts`), controllable from both the Status Bar (`AppStatusBar.tsx`) and `Settings → Security Center` (`SettingsSections.tsx`) with official `ConfirmDialog` confirmation.
4. **Bugs Identified & Fixed During System Core Audit**:
   - **`Sidebar.tsx` (`handleRenameRepository`)**: Fixed `piListWorkspaceRegistry()` return-type bug (`registry.find` -> `registry?.items.find(...).workspaceId`) and `piCreateWorkspace()` return-type bug (`?.id` -> `?.workspace?.workspaceId`) so workspace renaming works even when `workspaceId` was not yet cached.
   - **`Sidebar.tsx` (`SessionRowProps`) & `SubagentIndicator.tsx`**: Made `SessionRow` optional callbacks (`showStatusDot`, `showTime`, `onContextMenu`, `onTogglePin`, `onToggleArchive`, `onDelete`, `onRename`) optional with safe defaults and `?.` chaining so `SessionRowWithSubagents` compiles and renders without missing-prop errors.
   - **`DropdownMenu.tsx`**: Fixed React 18 `LegacyRef<HTMLDivElement>` type mismatch on `menuRef`.
   - **`src/features/app/types.ts`**: Added missing `selectedWorkspaceCwd?: string | null` property to `AppShellRuntime` used by `AppShell.tsx` and `useAppShellRuntime.ts`.
