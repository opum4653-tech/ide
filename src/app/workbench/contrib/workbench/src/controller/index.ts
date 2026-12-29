/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotMap } from "@app/slots";
export type { SlotMap };

declare module "@app/slots" {
  interface SlotMap {

    "overlay.search": { kind: "single"; scope: "root" };

    "workbench.preview.docx": { kind: "single"; scope: "root" };
    "workbench.preview.xlsx": { kind: "single"; scope: "root" };
    "workbench.preview.pptx": { kind: "single"; scope: "root" };
  }
}

export { SearchOverlay } from "../components/pickers/SearchOverlay";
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
} from "../components/pickers/ModelSelector";
export type { ModelOption, ThinkingLevel } from "../components/pickers/ModelSelector";
export { PermissionPicker } from "../components/pickers/PermissionPicker";
export { AssistantCalendarPanel } from "../components/workspace/AssistantCalendarPanel";
export { AssistantWorkspacePanel, AssistantExtensionPanel } from "../components/workspace/AssistantWorkspacePanel";
export type { AssistantWorkspacePanelProps } from "../components/workspace/AssistantWorkspacePanel";

export { BrowserPreview } from "../components/browser/BrowserPreview";
export { BuddyDirectory } from "../components/workspace/BuddyDirectory";
export type { BuddyEntry } from "../components/workspace/BuddyDirectory";
export { FilePreview } from "../components/preview/FilePreview";
export { MediaImagePreview } from "../components/preview/MediaImagePreview";
export type { MediaImagePreviewProps } from "../components/preview/MediaImagePreview";
export { MonacoCodePreview } from "../components/preview/MonacoCodePreview";
export type { MonacoCodePreviewProps } from "../components/preview/MonacoCodePreview";
export { MonacoDiffView } from "../components/preview/MonacoDiffView";
export type { MonacoDiffViewProps } from "../components/preview/MonacoDiffView";
export { LocalAssistantView } from "../components/workspace/LocalAssistantView";
export { ProjectCollaborationTab } from "../components/workspace/ProjectCollaborationTab";
export { ProjectDetailView } from "../components/workspace/ProjectDetailView";
export { RecoveryList } from "../components/workspace/RecoveryList";
export { RendererContributionView, RendererContributionCard, RendererSlotView } from "../components/workspace/RendererContributionView";
export { SlashCommands, slashCommandsKeyHandler, NATIVE_PI_COMMANDS } from "../components/pickers/SlashCommands";
export { TeamStatusView } from "../components/workspace/TeamStatusView";
export { WorkflowBlackboard, computeWorkflowLevels } from "../components/workspace/WorkflowBlackboard";
export type { WorkflowBlackboardProps } from "../components/workspace/WorkflowBlackboard";

export { ArtifactTabsBar } from "../components/preview/ArtifactTabsBar";
export { ArtifactBreadcrumb, buildBreadcrumbItems } from "../components/preview/ArtifactBreadcrumb";
export type {
  ArtifactBreadcrumbProps,
  ArtifactBreadcrumbSegment,
} from "../components/preview/ArtifactBreadcrumb";
export { ArtifactViewerHeader } from "../components/preview/ArtifactViewerHeader";
export type {
  ArtifactViewerHeaderProps,
  ArtifactViewerStatus,
  ArtifactViewerStatusTone,
} from "../components/preview/ArtifactViewerHeader";
export { ViewerToolbar } from "../components/preview/ViewerToolbar";
export type { ViewerToolbarMenuItem, ViewerToolbarProps } from "../components/preview/ViewerToolbar";

export { DocxPreview } from "../components/preview/DocxPreview";
export type { DocxPreviewProps } from "../components/preview/DocxPreview";
export { XlsxPreview } from "../components/preview/XlsxPreview";
export type { XlsxPreviewProps } from "../components/preview/XlsxPreview";
export { PptxPreview } from "../components/preview/PptxPreview";
export type { PptxPreviewProps } from "../components/preview/PptxPreview";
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
export { FileTreeView } from "../components/preview/FileTreeView";
export type { FileTreeViewProps, FileTreeSlotComponent } from "../components/preview/FileTreeView";
export { ViewSelector, defaultViews } from "../components/pickers/ViewSelector";
