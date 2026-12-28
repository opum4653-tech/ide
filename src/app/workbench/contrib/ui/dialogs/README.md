# @ninide/ui-dialogs

> Common dialogs layer. Hosts system-level modal dialogs for confirmation, prompts, forms, permission checks, and file/project selection.

## Role and Boundaries

This package is an independent subpackage under the NinIDE workbench UI plugin architecture, following the rules in `src/ninide/workbench/ui/AGENTS.md`:

- **Package Name**: `@ninide/ui-dialogs`, directory `src/ninide/workbench/contrib/dialogs/`
- **Registration Surface**: Only injects slots via the `./client` subpath by calling `apply()` when `SlotProvider` mounts; never registers React components with top-level module side effects
- **Public API**: All runtime exports are centralized in `src/index.ts`, summarized below
- **Styling**: `*.module.css` files are self-contained; theme tokens are consumed across packages from `@ninide/ui-theme`

## Public API Summary

- Components: `AboutDialog` <- `./AboutDialog`
- Components: `ConfirmDialog` <- `./ConfirmDialog`
- Types: `ConfirmTone` <- `./ConfirmDialog`
- Components: `FeedbackDialog` <- `./FeedbackDialog`
- Components: `FolderTrustDialog` <- `./FolderTrustDialog`
- Components: `ModalIcon` <- `./ModalIcon`
- Components: `ModalShell, ModalHead, ModalBody, ModalFooter` <- `./ModalShell`
- Types: `ModalTone, ModalShellProps, ModalHeadProps` <- `./ModalShell`
- Components: `PermissionInlineCard` <- `./PermissionDialog`
- Components: `ProjectConfirmDialog, ProjectInputDialog` <- `./ProjectDialog`
- Components: `PromptDialog` <- `./PromptDialog`

> See `src/index.ts` for full signatures. Subpath imports:

- `@ninide/ui-dialogs/client` — slot registration entrypoint invoked by `@ninide/ui-runtime`
- `@ninide/ui-dialogs/invariant` — invariant companion (development-time type guards)

## Collaboration Patterns

1. **Type Augmentation**: If a package declares slot types (e.g., `ui-slots`, `ui-settings-models`), other packages can extend them via `declare module "@ninide/ui-slots"`
2. **Cross-package Imports**: `import { Foo } from "@ninide/ui-other"`, with path aliases maintained in `build/tsconfigPackageBase.json`
3. **Theme Interop**: Consume only theme tokens (`var(--wb-*)`); never hardcode colors or spacing in this package

## TypeScript Configuration

This package inherits from `src/ninide/workbench/contrib/tsconfig.base.client.json`, which extends `build/tsconfigBase.json`. Workspace path aliases are inherited from `build/tsconfigPackageBase.json`.

## Testing

Shares the root Vitest configuration. When adding new components, add rendering or interaction tests under `src/__tests__/`.

## References

- `src/ninide/workbench/ui/AGENTS.md` — Workbench UI package conventions
