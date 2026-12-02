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

export { SearchOverlay } from "../components/SearchOverlay";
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
} from "../components/ModelSelector";
export type { ModelOption, ThinkingLevel } from "../components/ModelSelector";
export { PermissionPicker } from "../components/PermissionPicker";
export { AssistantCalendarPanel } from "../components/AssistantCalendarPanel";
export { AssistantWorkspacePanel, AssistantExtensionPanel } from "../components/AssistantWorkspacePanel";
export type { AssistantWorkspacePanelProps } from "../components/AssistantWorkspacePanel";

export { BrowserPreview } from "../components/BrowserPreview";
export { BuddyDirectory } from "../components/BuddyDirectory";
export type { BuddyEntry } from "../components/BuddyDirectory";
export { FilePreview } from "../components/FilePreview";
export { MonacoCodePreview } from "../components/MonacoCodePreview";
export type { MonacoCodePreviewProps } from "../components/MonacoCodePreview";
export { MonacoDiffView } from "../components/MonacoDiffView";
export type { MonacoDiffViewProps } from "../components/MonacoDiffView";
export { LocalAssistantView } from "../components/LocalAssistantView";
export { ProjectCollaborationTab } from "../components/ProjectCollaborationTab";
export { ProjectDetailView } from "../components/ProjectDetailView";
export { RecoveryList } from "../components/RecoveryList";
export { RendererContributionView, RendererContributionCard, RendererSlotView } from "../components/RendererContributionView";
export { SlashCommands, slashCommandsKeyHandler, NATIVE_PI_COMMANDS } from "../components/SlashCommands";
export { TeamStatusView } from "../components/TeamStatusView";
export { WorkflowBlackboard, computeWorkflowLevels } from "../components/WorkflowBlackboard";
export type { WorkflowBlackboardProps } from "../components/WorkflowBlackboard";

export { ArtifactTabsBar } from "../components/ArtifactTabsBar";
export { ArtifactBreadcrumb, buildBreadcrumbItems } from "../components/ArtifactBreadcrumb";
export type {
  ArtifactBreadcrumbProps,
  ArtifactBreadcrumbSegment,
} from "../components/ArtifactBreadcrumb";
export { ArtifactViewerHeader } from "../components/ArtifactViewerHeader";
export type {
  ArtifactViewerHeaderProps,
  ArtifactViewerStatus,
  ArtifactViewerStatusTone,
} from "../components/ArtifactViewerHeader";
export { ViewerToolbar } from "../components/ViewerToolbar";
export type { ViewerToolbarMenuItem, ViewerToolbarProps } from "../components/ViewerToolbar";

export { DocxPreview } from "../components/DocxPreview";
export type { DocxPreviewProps } from "../components/DocxPreview";
export { XlsxPreview } from "../components/XlsxPreview";
export type { XlsxPreviewProps } from "../components/XlsxPreview";
export { PptxPreview } from "../components/PptxPreview";
export type { PptxPreviewProps } from "../components/PptxPreview";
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
export { FileTreeView } from "../components/FileTreeView";
export type { FileTreeViewProps, FileTreeSlotComponent } from "../components/FileTreeView";
export { ViewSelector, defaultViews } from "../components/ViewSelector";
