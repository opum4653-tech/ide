# @ninide/ui-workbench

> Workbench layer. Hosts multi-panel views for agent workspaces, planning boards, previews, and diagnostics.

## Role & Boundaries

This package is a standalone UI package under `src/ninide/workbench/contrib/workbench/`, following `src/ninide/workbench/ui/AGENTS.md`:

- **Package Name**: `@ninide/ui-workbench`, directory `src/ninide/workbench/contrib/workbench/`
- **Registration Surface**: Only registers slots inside `apply()` exported from `./client` when `SlotProvider` mounts
- **Public API**: Runtime exports are centralized in `src/index.ts`
- **Styling**: `*.module.css` is self-contained; theme tokens come from `var(--wb-*)`

## Public API Summary

- `SearchOverlay`, `ModelSelector`, `PermissionPicker`, `AssistantCalendarPanel`
- `AssistantWorkspacePanel`, `AssistantExtensionPanel`, `BrowserPreview`, `BuddyDirectory`
- `FilePreview`, `LocalAssistantView`, `ProjectCollaborationTab`, `ProjectDetailView`
- `RecoveryList`, `RendererContributionView`, `RendererContributionCard`, `RendererSlotView`
- `SlashCommands`, `slashCommandsKeyHandler`, `TeamStatusView`
- `WorkflowBlackboard`, `computeWorkflowLevels`, `ArtifactTabsBar`, `ArtifactBreadcrumb`, `ArtifactViewerHeader`, `ViewerToolbar`
- `DocxPreview`, `XlsxPreview`, `PptxPreview`, `FileTreeView`, `ViewSelector`, `defaultViews`

File trees, tabs, file changes, and preview placeholders share the built-in VS Code Seti file icon mapping matched by special filenames, compound extensions, and Monaco language associations.

## Viewer Chrome (`ArtifactTabsBar` / Header / Toolbar)

Three composable layers driven purely by props:

- Unhandled toolbar actions are automatically `disabled` with `aria-label` and `title`.
- Breadcrumbs and toolbars are controlled components.
- `ArtifactTabsBar` supports middle-click close, wheel horizontal scroll, drag reorder, and optional overflow menus.

## Embedded Office Preview

Uses lazy dynamic imports (`office-preview-loader.ts`) with caller-provided fallback rendering:

- `DocxPreview` (`docx-preview`)
- `XlsxPreview` (`xlsx`)
- `PptxPreview` (`pptx-preview`)
- Legacy binary `.doc` / `.xls` / `.ppt` intentionally return `null` from `pickOfficePreviewKind(filename)` to route to explicit unsupported fallback UI.

## Subpath Imports

- `@ninide/ui-workbench/client` — slot registration entrypoint invoked by `@ninide/ui-runtime`
- `@ninide/ui-workbench/invariant` — development-time invariant helper

## TypeScript Configuration

Extends `src/ninide/workbench/contrib/tsconfig.base.client.json` and `build/tsconfigPackageBase.json`.

## Tests

Covered by the root Vitest configuration under `src/__tests__/`.
