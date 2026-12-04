# Project map and architecture direction

Last verified: 2026-12-04.

## Current repository layers

| Area | Current location | Responsibility |
|---|---|---|
| Renderer application | `src/` + `src/ninide/workbench/browser/` | React/TypeScript workbench shell, routes, stores, styles, and shared renderer code |
| VS Code-aligned source layers | `src/ninide/` | Platform and workbench source organized by responsibility |
| Common lifecycle primitives | `src/ninide/base/` | Shared disposable, event, type, and layout contracts |
| Platform services | `src/ninide/platform/` | Reusable platform abstractions (terminal contracts, renderer host, etc.) |
| Editor (thin) | `src/ninide/editor/` | Workspace editor pane/tabs only; not a full VS Code editor layer yet |
| Workbench contributions | `src/ninide/workbench/contrib/` | UI domains shipped as `@ninide/ui-*` workspace packages |
| UI package contract | `src/ninide/workbench/contrib/AGENTS.md` | Required slot, package, styling, and localization conventions |
| Product / Electron host | `src/ninide/code/` | `electronMain/`, `electronPreload/`, `electronBrowser/` process entry layers |
| Domain/runtime packages | `packages/` | Capabilities, runtime, collaboration, storage, and shared domain code |

`src/ninide/` currently contains `base/`, `platform/`, `editor/`, `workbench/`,
and `code/`. The `editor/` layer is intentionally thin (workspace pane/tabs).
Do not invent empty look-alike folders. Expand a layer only when a real,
reviewed subsystem lands there.

## VS Code layout target

Use Microsoft VS Code’s `src/vs/` structure as the architectural and
file-placement reference, mapped onto NinIDE’s `src/ninide/` prefix:

- `src/ninide/base/` — reusable low-level common and browser utilities.
- `src/ninide/platform/` — reusable services and platform abstractions.
- `src/ninide/editor/` — editor model, browser UI, and editor contributions.
- `src/ninide/workbench/` — product workbench, services, contributions, and
  user-facing features (`browser/`, `common/`, `contrib/`, `services/`).
- `src/ninide/code/` — product/host-specific Electron entry layers.

For NinIDE, retain React/TSX for the AI-agent and workbench UI while placing
its systems in the closest matching `src/ninide/` layer. Electron’s main and
preload code stays under `src/ninide/code/` as process-specific hosts; do not
import main-process implementation from the renderer.

## Agent controller placement

- `src/ninide/code/electronMain/host/agent/` contains the host-side agent
  runtime, grouped into `mainAgent/`, `subagents/`, `sessions/`, `context/`,
  `tools/`, `permissions/`, `providers/`, `plugins/`, `composition/`, and `ipc/`.
- `src/ninide/code/electronMain/ipc/` retains the general Electron IPC
  bootstrap, validation, and non-agent handlers. Agent-specific registrations
  live under the host agent controller.
- Renderer views and feature adapters remain in `src/ninide/workbench/`.
  Electron preload stays in `src/ninide/code/electronPreload/`; its
  `agentBridge.ts` uses the shared allowlisted IPC transport. Agent IPC
  contracts live in `src/ninide/platform/agent/common/`, while the renderer
  `AgentClient` adapter lives in `src/ninide/platform/agent/browser/`.

## Migration rules

- New code should use the closest existing VS Code-style layer; avoid adding
  new top-level folders for responsibilities already represented in `src/ninide/`.
- Migrate one bounded subsystem at a time. Update imports, package/workspace
  discovery, TypeScript references/aliases, Vite/Electron inputs, tests, and
  docs together.
- Keep existing package boundaries and runtime behavior until a migration
  explicitly replaces them. Do not mass-move `packages/` or UI packages without
  a scoped migration task and validation plan.
- Prefer VS Code’s service contracts, dependency direction, contribution
  registration, and test patterns over copying implementation wholesale.
- `src/ninide/code/electronBrowser/workbench.html` is the renderer
  entry/bootstrap only. User-facing views belong in TypeScript/React under
  `src/ninide/workbench/`.

## Known package conventions

`src/ninide/workbench/contrib/AGENTS.md` defines the UI package skeleton,
`apply` registration, slot-only composition, and CSS/localization boundaries.
Follow it for changes inside `@ninide/ui-*` contrib packages; this handbook
does not replace it.

Global CSS tokens live in `src/ninide/workbench/browser/styles/`
(`globals.css`, `modals.css`, `dropdown.css`, `scrollbars.css`).

The workspace uses pnpm. Common validation entry points include
`pnpm typecheck`, `pnpm test`, `pnpm build`, and
`node scripts/verifyUiBoundaries.ts`. For a package-level check, use its own
`tsconfig.json` and existing tests.

## Upstream snapshot

- Microsoft VS Code repository: <https://github.com/microsoft/vscode>
- Observed `main` revision on 2026-11-24:
  `3c3f56db86a4034c108ae3642c8a58173d31b1ae`
- VS Code is MIT-licensed. Preserve its license and file-level notices when
  reusing code; check any file-specific or bundled third-party terms too.
- This repository has not vendored the VS Code source tree. Consult the
  official repository for structure and adapt only the modules needed by a
  scoped NinIDE change.
