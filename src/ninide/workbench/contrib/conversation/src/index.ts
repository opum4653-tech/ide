/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotMap } from "@ninide/ui-slots";
 
import type { ComposerProps as ComposerOwnProps } from "./Composer";
import type {
  ConversationBodyProps,
  ConversationMarkdownProps,
  ConversationToolSideProps,
} from "./conversationSlots";
import type { ConversationViewProps } from "./conversationView";
import type { ConversationApprovalProps } from "./conversationApprovals";

export type { SlotMap };

export { ChatView } from "./ChatView";
export { TerminalPanel } from "./chatview/TerminalPanel";
export type { TerminalPanelProps } from "./chatview/TerminalPanel";
export { GitSection, GitDiffView } from "./chatview/GitPanel";
export type { GitSectionProps, GitDiffViewProps, GitLogEntry } from "./chatview/GitPanel";
export { ContextUsagePill } from "./ContextUsagePill";
export { ChatShortcutOverlay, CHAT_SHORTCUTS } from "./chatview/ChatShortcutOverlay";
export type { ChatShortcutOverlayProps } from "./chatview/ChatShortcutOverlay";
export { ChatRail } from "./ChatRail";
export { ChatMinimap, minimapColor } from "./ChatMinimap";
export type { ChatMinimapProps, ChatMinimapSegment, ChatMinimapSegmentKind } from "./ChatMinimap";
export { BranchNavigator, branchLabel } from "./BranchNavigator";
export type { BranchNavigatorProps, BranchNode } from "./BranchNavigator";
export { ExtensionStatusBar } from "./ExtensionStatusBar";
export type { ExtensionStatusBarProps, ExtensionStatus, ExtensionStatusEntry } from "./ExtensionStatusBar";
export { ExtensionWidgets, widgetBodyText } from "./ExtensionWidgets";
export type { ExtensionWidgetsProps, ExtensionWidget, ExtensionWidgetAction } from "./ExtensionWidgets";
export { Composer } from "./Composer";
export { PiReloadFailureBanner } from "./PiReloadFailureBanner";
export type { PiReloadFailureState } from "./PiReloadFailureBanner";
export { FileChangesPanel } from "./FileChangesPanel";
export { FindBar, isFindHit } from "./FindBar";
export { InputAddMenu } from "./InputAddMenu";
export { LoadingRow } from "./LoadingRow";
export { MessageItem } from "./MessageItem";
export { AnsiText } from "./AnsiText";
export { QuestionInlineCard } from "./QuestionInlineCard";
export { RewindBar } from "./RewindBar";
export { ToolCallCard, ToolCallDetailBody } from "./ToolCallCard";
export { TurnErrorCard } from "./TurnErrorCard";
export { TooltipButton } from "./TooltipButton";
export type { TooltipButtonProps } from "./TooltipButton";
export { ToolSidePanel } from "./ToolSidePanel";
export type { ToolSidePanelMode } from "./ToolSidePanel";
export {
  MAIN_MIN_WIDTH,
  NAV_COLLAPSED_WIDTH,
  NAV_DEFAULT_WIDTH,
  NAV_MAX_WIDTH,
  NAV_MIN_WIDTH,
  NAV_SASH_WIDTH,
  PANEL_DEFAULT_WIDTH,
  PANEL_MAX_VIEWPORT_RATIO,
  PANEL_MIN_WIDTH,
  clampNavWidth,
  clampPanelWidth,
  maxPanelWidth,
  resolvePanelLayout,
  resolvePanelMode,
} from "./toolSidePanelLayout";
export type {
  PanelLayout,
  PanelLayoutInput,
  PanelLayoutMode,
} from "./toolSidePanelLayout";
export { useViewportWidth } from "./useViewportWidth";

export { StreamingCaret } from "./StreamingCaret";
export type { StreamingCaretProps } from "./StreamingCaret";
export {
  CitationChip,
  ChatCitationProvider,
  useCitationResolver,
} from "./parts/CitationChip";
export type { Citation, CitationResolver, ChatCitationProviderProps } from "./parts/CitationChip";
export {
  ArtifactChip,
  ChatArtifactProvider,
  useArtifactResolver,
} from "./parts/ArtifactChip";
export type {
  ArtifactMeta,
  ArtifactKind,
  ArtifactResolver,
  ChatArtifactProviderProps,
} from "./parts/ArtifactChip";
export {
  MessagePartRegistry,
} from "./MessagePartRegistry";
export type { MessagePartKind, MessagePartRenderProps } from "./parts/registryDefaults";
export { MessageRewindMenu } from "./parts/MessageRewindMenu";
export type { MessageRewindMenuProps } from "./parts/MessageRewindMenu";
export { FileChangesComposerBar } from "./parts/FileChangesComposerBar";
export type { FileChangesComposerBarProps } from "./parts/FileChangesComposerBar";
export { ToolGroupSummary } from "./parts/ToolGroupSummary";
export type { ToolGroupSummaryProps } from "./parts/ToolGroupSummary";
export {
  clusterToolCalls,
  groupParallelToolCalls,
  countParallelClusters,
} from "@/lib/ui/timelineUtils";
export type { ToolCallCluster } from "@/lib/ui/timelineUtils";

declare module "@ninide/ui-slots" {
  interface SlotMap {
     
    "conversation.body": {
      kind: "single";
      scope: "session-maybe";
      owner: ConversationBodyProps;
    };
     
    "conversation.composer": {
      kind: "single";
      scope: "session-maybe";
      owner: ComposerOwnProps;
    };
     
    "conversation.toolside": {
      kind: "list";
      scope: "session";
      owner: ConversationToolSideProps;
    };
     
    "conversation.message.markdown": {
      kind: "single";
      scope: "session";
      owner: ConversationMarkdownProps;
    };

    "composer.toolbar.action": {
      kind: "list";
      scope: "session";
      owner: ComposerToolbarAction;
    };

    "conversation.view": {
      kind: "keyed";
      scope: "session";
      owner: ConversationViewProps;
    };

    "conversation.approvals": {
      kind: "list";
      scope: "session";
      owner: ConversationApprovalProps;
    };
  }
}

export type ComposerToolbarAction = {
  id: string;
  label: string;
  title?: string;
  icon?: string;
   
  onClick?: () => void;
   
  disabled?: boolean;
};

export {
  ConversationBody,
  ConversationComposer,
  ConversationMarkdown,
  ConversationToolSide,
} from "./conversationSlots";
export type {
  ConversationBodyProps,
  ConversationMarkdownProps,
  ConversationToolSideProps,
} from "./conversationSlots";
export type { ComposerProps } from "./Composer";
export { MentionPicker } from "./MentionPicker";
export type { MentionPickerProps } from "./MentionPicker";

export {
  ConversationViewOutlet,
  ConversationViewTabs,
  ConversationResultView,
  ConversationContentView,
  useConversationViews,
} from "./conversationView";
export type { ConversationViewProps, ConversationViewPayload } from "./conversationView";
export { ConversationApprovals } from "./conversationApprovals";
export type {
  ConversationApprovalProps,
  ConversationApprovalImpl,
} from "./conversationApprovals";
