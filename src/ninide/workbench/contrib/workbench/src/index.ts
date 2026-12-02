/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotMap } from "@ninide/ui-slots";
export type { SlotMap };

declare module "@ninide/ui-slots" {
  interface SlotMap {

    "overlay.search": { kind: "single"; scope: "root" };

    "workbench.preview.docx": { kind: "single"; scope: "root" };
    "workbench.preview.xlsx": { kind: "single"; scope: "root" };
    "workbench.preview.pptx": { kind: "single"; scope: "root" };
  }
}

export { SearchOverlay } from "./SearchOverlay";
export {
  filterPluginCommands,
  matchPluginSlashCommand,
  parseSlashQuery,
  pluginCommandLabel,
  runPluginCommand,
} from "./pluginCommands";
export type { PluginCommandPayload } from "./pluginCommands";
export {
  ModelSelector,
  inferCapabilities,
  type CapabilityHint,
} from "./ModelSelector";
export type { ModelOption, ThinkingLevel } from "./ModelSelector";
export { PermissionPicker } from "./PermissionPicker";
export { AssistantCalendarPanel } from "./AssistantCalendarPanel";
export { AssistantWorkspacePanel, AssistantExtensionPanel } from "./AssistantWorkspacePanel";
export type { AssistantWorkspacePanelProps } from "./AssistantWorkspacePanel";

export { BrowserPreview } from "./BrowserPreview";
export { BuddyDirectory } from "./BuddyDirectory";
export type { BuddyEntry } from "./BuddyDirectory";
export { FilePreview } from "./FilePreview";
export { MonacoCodePreview } from "./MonacoCodePreview";
export type { MonacoCodePreviewProps } from "./MonacoCodePreview";
export { MonacoDiffView } from "./MonacoDiffView";
export type { MonacoDiffViewProps } from "./MonacoDiffView";
export { LocalAssistantView } from "./LocalAssistantView";
export { ProjectCollaborationTab } from "./ProjectCollaborationTab";
export { ProjectDetailView } from "./ProjectDetailView";
export { RecoveryList } from "./RecoveryList";
export { RendererContributionView, RendererContributionCard, RendererSlotView } from "./RendererContributionView";
export { SlashCommands, slashCommandsKeyHandler, NATIVE_PI_COMMANDS } from "./SlashCommands";
export { TeamStatusView } from "./TeamStatusView";
export { WorkflowBlackboard, computeWorkflowLevels } from "./WorkflowBlackboard";
export type { WorkflowBlackboardProps } from "./WorkflowBlackboard";

export { ArtifactTabsBar } from "./ArtifactTabsBar";
export { ArtifactBreadcrumb, buildBreadcrumbItems } from "./ArtifactBreadcrumb";
export type {
  ArtifactBreadcrumbProps,
  ArtifactBreadcrumbSegment,
} from "./ArtifactBreadcrumb";
export { ArtifactViewerHeader } from "./ArtifactViewerHeader";
export type {
  ArtifactViewerHeaderProps,
  ArtifactViewerStatus,
  ArtifactViewerStatusTone,
} from "./ArtifactViewerHeader";
export { ViewerToolbar } from "./ViewerToolbar";
export type { ViewerToolbarMenuItem, ViewerToolbarProps } from "./ViewerToolbar";

export { DocxPreview } from "./DocxPreview";
export type { DocxPreviewProps } from "./DocxPreview";
export { XlsxPreview } from "./XlsxPreview";
export type { XlsxPreviewProps } from "./XlsxPreview";
export { PptxPreview } from "./PptxPreview";
export type { PptxPreviewProps } from "./PptxPreview";
export {
  decodeDataUrl,
  officePreviewKindLabel,
  pickOfficePreviewKind,
  toArrayBuffer,
} from "./officePreview";
export type { OfficePreviewKind } from "./officePreview";
export { loadDocxPreview, loadPptxPreview, loadXlsx } from "./officePreviewLoader";
export type {
  DocxPreviewModule,
  PptxPreviewModule,
  PptxPreviewer,
  XlsxModule,
  XlsxWorkbook,
} from "./officePreviewLoader";

export { projectArtifact } from "./artifactViewModel";
export type { ArtifactViewModel, ArtifactViewStatus } from "./artifactViewModel";
export { resolveArtifactPreview } from "./artifactPreviewRoute";
export type { ArtifactPreviewResult, ArtifactPreviewRoute } from "./artifactPreviewRoute";
export { FileTreeView } from "./FileTreeView";
export type { FileTreeViewProps, FileTreeSlotComponent } from "./FileTreeView";
export { ViewSelector, defaultViews } from "./ViewSelector";
