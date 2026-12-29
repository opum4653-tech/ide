# Project map and architecture direction

Last verified: 2026-12-04.

## Current repository layers

| Area | Current location | Responsibility |
|---|---|---|
| Renderer application | `src/` + `src/app/workbench/browser/` | React/TypeScript workbench shell, routes, stores, styles, and shared renderer code |
| VS Code-aligned source layers | `src/app/` | Platform and workbench source organized by responsibility |
| Common lifecycle primitives | `src/app/base/` | Shared disposable, event, type, and layout contracts |
| Platform services | `src/app/platform/` | Reusable platform abstractions (terminal contracts, renderer host, etc.) |
| Editor (thin) | `src/app/editor/` | Workspace editor pane/tabs only; not a full VS Code editor layer yet |
| Workbench contributions | `src/app/workbench/contrib/` | UI domains shipped as `@app/ui-*` workspace packages |
| UI package contract | `src/app/workbench/contrib/AGENTS.md` | Required slot, package, styling, and localization conventions |
| Product / Electron host | `src/app/code/` | `electronMain/`, `electronPreload/`, `electronBrowser/` process entry layers |
| Domain/runtime packages | `packages/` | Capabilities, runtime, collaboration, storage, and shared domain code |

`src/app/` currently contains `base/`, `platform/`, `editor/`, `workbench/`,
and `code/`. The `editor/` layer is intentionally thin (workspace pane/tabs).
Do not invent empty look-alike folders. Expand a layer only when a real,
reviewed subsystem lands there.

## VS Code layout target

Use Microsoft VS Code’s `src/vs/` structure as the architectural and
file-placement reference, mapped onto NinIDE’s `src/app/` prefix:

- `src/app/base/` — reusable low-level common and browser utilities.
- `src/app/platform/` — reusable services and platform abstractions.
- `src/app/editor/` — editor model, browser UI, and editor contributions.
- `src/app/workbench/` — product workbench, services, contributions, and
  user-facing features (`browser/`, `common/`, `contrib/`, `services/`).
- `src/app/code/` — product/host-specific Electron entry layers.

For NinIDE, retain React/TSX for the AI-agent and workbench UI while placing
its systems in the closest matching `src/app/` layer. Electron’s main and
preload code stays under `src/app/code/` as process-specific hosts; do not
import main-process implementation from the renderer.

## Agent controller placement

- `src/app/code/electronMain/host/agent/` contains the single canonical host-side
  agent runtime and Unified Brain (`brain/`), grouped into `brain/`,
  `mainAgent/`, `subagents/`, `sessions/`, `context/`, `tools/`, `permissions/`,
  `providers/`, `plugins/`, `composition/`, and `ipc/`.
- Always consult [`docs/README.md`](../../docs/README.md) and
  [`docs/UNIFIED_BRAIN_A_TO_Z.md`](../../docs/UNIFIED_BRAIN_A_TO_Z.md) before
  modifying Brain, Tool, Memory, Subagent, or Security modules.
- `src/app/code/electronMain/ipc/` retains the general Electron IPC
  bootstrap, validation, and non-agent handlers. Agent-specific registrations
  live under the host agent controller.
- Renderer views and feature adapters remain in `src/app/workbench/`.
  Electron preload stays in `src/app/code/electronPreload/`; its
  `agentBridge.ts` uses the shared allowlisted IPC transport. Agent IPC
  contracts live in `src/app/platform/agent/common/`, while the renderer
  `AgentClient` adapter lives in `src/app/platform/agent/browser/`.

## Migration rules

- New code should use the closest existing VS Code-style layer; avoid adding
  new top-level folders for responsibilities already represented in `src/app/`.
- Migrate one bounded subsystem at a time. Update imports, package/workspace
  discovery, TypeScript references/aliases, Vite/Electron inputs, tests, and
  docs together.
- Keep existing package boundaries and runtime behavior until a migration
  explicitly replaces them. Do not mass-move `packages/` or UI packages without
  a scoped migration task and validation plan.
- Prefer VS Code’s service contracts, dependency direction, contribution
  registration, and test patterns over copying implementation wholesale.
- `src/app/code/electronBrowser/workbench.html` is the renderer
  entry/bootstrap only. User-facing views belong in TypeScript/React under
  `src/app/workbench/`.

## Known package conventions

`src/app/workbench/contrib/AGENTS.md` defines the UI package skeleton,
`apply` registration, slot-only composition, and CSS/localization boundaries.
Follow it for changes inside `@app/ui-*` contrib packages; this handbook
does not replace it.

Global CSS tokens live in `src/app/workbench/browser/styles/`
(`globals.css`, `modals.css`, `dropdown.css`, `scrollbars.css`).

All async/loading UI states MUST use the 4-pillar skeleton system
(**Skeleton Loading UI**, **Content Placeholder**, **Shimmer Effect**,
**Skeleton Card**) from `@app/primitives`
(`src/app/workbench/contrib/ui/primitives/src/components/Skeleton.tsx` &
`SkeletonCard.tsx`), styled via `--wb-skeleton-*` Light/Dark tokens in
`globals.css` with borderless structure matched to real cards.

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
