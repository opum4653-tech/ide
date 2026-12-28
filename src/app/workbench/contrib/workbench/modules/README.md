# @ninide/ui-modules

> Module management UI layer. Handles browsing, enabling, disabling, and configuring third-party plugins and extension modules alongside NinIDE's plugin loader.

## Role & Boundaries

This package is a standalone UI package under `src/ninide/workbench/contrib/modules/`, following `src/ninide/workbench/ui/AGENTS.md`:

- **Package Name**: `@ninide/ui-modules`, directory `src/ninide/workbench/contrib/modules/`
- **Registration Surface**: Only registers slots inside `apply()` exported from `./client` when `SlotProvider` mounts; no module-level React side effects
- **Public API**: Runtime exports are centralized in `src/index.ts`
- **Styling**: `*.module.css` is self-contained; theme tokens come from `var(--wb-*)`

## Public API Summary

**renderer-host Compatibility Layer**

- `ClientModuleSystem` / `loadRendererPlugin` and their types — client-side host interface for third-party `dsh.client` / `ninide.client` modules initialized by the runtime at boot; this package re-exports them without duplication.

## Slots

`src/index.ts` extends `@ninide/ui-slots` via module augmentation:

| Slot                       | kind     | scope           | owner props            |
| -------------------------- | -------- | --------------- | ---------------------- |
| `modules.marketplace`      | `single` | `session-maybe` | `MarketplaceTabProps`  |
| `modules.marketplace.item` | `list`   | `session-maybe` | `MarketplaceCardProps` |

`scope=session-maybe`: Marketplace resources are profile-scoped and do not require an active session. Registrars inject data and actions via owner props so `apply()` has zero IPC or network side effects.

## Subpath Imports

- `@ninide/ui-modules/client` — slot registration entrypoint invoked by `@ninide/ui-runtime`
- `@ninide/ui-modules/invariant` — development-time invariant helper

## TypeScript Configuration

Extends `src/ninide/workbench/contrib/tsconfig.base.client.json` and `build/tsconfigPackageBase.json`. Path aliases are maintained in `tsconfig.json` and `electron.vite.config.ts`.

## Tests

Shared with the root Vitest configuration under `src/__tests__/`:

- `client.test.tsx` — `ClientModuleSystem` loading and registration contract
- `index-exports.test.ts` — top-level exports and slot registration
