/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotMap } from "@app/ui-slots";
 
import type { ComposerProps as ComposerOwnProps } from "../components/Composer";
import type {
  ConversationBodyProps,
  ConversationMarkdownProps,
  ConversationToolSideProps,
} from "../components/conversationSlots";
import type { ConversationViewProps } from "../components/conversationView";
import type { ConversationApprovalProps } from "../components/conversationApprovals";

export type { SlotMap };

export { ChatView } from "../components/ChatView";
export {
  playStatusChime,
  speakAssistantReply,
  stopSpeechSynthesis,
  type ChimeEventKind,
} from "../composer/controller/chimes";
export { TerminalPanel } from "../chatview/components/TerminalPanel";
export type { TerminalPanelProps } from "../chatview/components/TerminalPanel";
export { GitSection, GitDiffView } from "../chatview/components/GitPanel";
export type { GitSectionProps, GitDiffViewProps, GitLogEntry } from "../chatview/components/GitPanel";
export { ContextUsagePill } from "../components/ContextUsagePill";
export { ChatShortcutOverlay, CHAT_SHORTCUTS } from "../chatview/components/ChatShortcutOverlay";
export type { ChatShortcutOverlayProps } from "../chatview/components/ChatShortcutOverlay";
export { ChatRail } from "../components/ChatRail";
export { ChatMinimap, minimapColor } from "../components/ChatMinimap";
export type { ChatMinimapProps, ChatMinimapSegment, ChatMinimapSegmentKind } from "../components/ChatMinimap";
export { BranchNavigator, branchLabel } from "../components/BranchNavigator";
export type { BranchNavigatorProps, BranchNode } from "../components/BranchNavigator";
export { ExtensionStatusBar } from "../components/ExtensionStatusBar";
export type { ExtensionStatusBarProps, ExtensionStatus, ExtensionStatusEntry } from "../components/ExtensionStatusBar";
export { ExtensionWidgets, widgetBodyText } from "../components/ExtensionWidgets";
export type { ExtensionWidgetsProps, ExtensionWidget, ExtensionWidgetAction } from "../components/ExtensionWidgets";
export { Composer } from "../components/Composer";
export { PiReloadFailureBanner } from "../components/PiReloadFailureBanner";
export type { PiReloadFailureState } from "../components/PiReloadFailureBanner";
export { FileChangesPanel } from "../components/FileChangesPanel";
export {
  SessionChangesReviewPanel,
  type SessionChangesReviewPanelProps,
} from "../parts/SessionChangesReviewPanel";
export { FindBar, isFindHit } from "../components/FindBar";
export { InputAddMenu } from "../components/InputAddMenu";
export { LoadingRow } from "../components/LoadingRow";
export { MessageItem } from "../components/MessageItem";
export { AnsiText } from "../components/AnsiText";
export { QuestionInlineCard } from "../components/QuestionInlineCard";
export { RewindBar } from "../components/RewindBar";
export {
  UnifiedChatCard,
  ThoughtCard,
  ToolCallCard,
  ToolCallDetailBody,
  TerminalToolCard,
  ToolGroupCard,
  toolElapsedMs,
  formatToolDuration,
  extractErrorMessage,
} from "../components/UnifiedChatCard";
export type {
  UnifiedChatCardProps,
  ToolCallCardProps,
  TerminalToolCardProps,
} from "../components/UnifiedChatCard";
export {
  isTerminalToolKind,
  normalizeTerminalInvocation,
  unwrapToolOutputText,
  extractCdPrefix,
  classifyToolCategory,
  formatToolCardPresentation,
  formatToolGroupPresentation,
} from "./toolInvocation";
export type {
  NormalizedTerminalInvocation,
  ShellLanguage,
  ToolCardCategory,
  ToolCardPresentation,
} from "./toolInvocation";
export { TurnErrorCard } from "../components/TurnErrorCard";
export { TooltipButton } from "../components/TooltipButton";
export type { TooltipButtonProps } from "../components/TooltipButton";
export { ToolSidePanel } from "../components/ToolSidePanel";
export type { ToolSidePanelMode } from "../components/ToolSidePanel";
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
export {
  CitationChip,
  ChatCitationProvider,
  useCitationResolver,
} from "../parts/CitationChip";
export type { Citation, CitationResolver, ChatCitationProviderProps } from "../parts/CitationChip";
export {
  ArtifactChip,
  ChatArtifactProvider,
  useArtifactResolver,
} from "../parts/ArtifactChip";
export type {
  ArtifactMeta,
  ArtifactKind,
  ArtifactResolver,
  ChatArtifactProviderProps,
} from "../parts/ArtifactChip";
export {
  MessagePartRegistry,
} from "../components/MessagePartRegistry";
export type { MessagePartKind, MessagePartRenderProps } from "../parts/registryDefaults";
export { MessageRewindMenu } from "../parts/MessageRewindMenu";
export type { MessageRewindMenuProps } from "../parts/MessageRewindMenu";
export { FileChangesComposerBar } from "../parts/FileChangesComposerBar";
export type { FileChangesComposerBarProps } from "../parts/FileChangesComposerBar";
export { ToolGroupSummary } from "../parts/ToolGroupSummary";
export type { ToolGroupSummaryProps } from "../parts/ToolGroupSummary";
export {
  clusterToolCalls,
  groupParallelToolCalls,
  countParallelClusters,
} from "@/lib/ui/timelineUtils";
export type { ToolCallCluster } from "@/lib/ui/timelineUtils";

declare module "@app/ui-slots" {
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
} from "../components/conversationSlots";
export type {
  ConversationBodyProps,
  ConversationMarkdownProps,
  ConversationToolSideProps,
} from "../components/conversationSlots";
export type { ComposerProps } from "../components/Composer";
export { MentionPicker } from "../components/MentionPicker";
export type { MentionPickerProps } from "../components/MentionPicker";

export {
  ConversationViewOutlet,
  ConversationViewTabs,
  ConversationResultView,
  ConversationContentView,
  useConversationViews,
} from "../components/conversationView";
export type { ConversationViewProps, ConversationViewPayload } from "../components/conversationView";
export { ConversationApprovals } from "../components/conversationApprovals";
export type {
  ConversationApprovalProps,
  ConversationApprovalImpl,
} from "../components/conversationApprovals";
