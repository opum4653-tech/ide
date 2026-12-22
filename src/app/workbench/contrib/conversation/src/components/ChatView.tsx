/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Suspense, lazy, useEffect, useMemo, useRef, useState, useCallback } from "react";
import { X } from "lucide-react";
import {
  ChatViewBannerStack,
  type ExtensionUi,
} from "../chatview/components/ChatViewBannerStack";
import { ChatViewScrollStage } from "../chatview/components/ChatViewScrollStage";
import { ChatViewFooter } from "../chatview/components/ChatViewFooter";
import { ChatViewToolCards } from "../chatview/components/ChatViewToolCards";
import { useChatViewPauseYield } from "../chatview/controller/useChatViewPauseYield";
import { useChatViewStreaming } from "../chatview/controller/useChatViewStreaming";
import { useChatViewRetry } from "../chatview/controller/useChatViewRetry";
import { useChatViewRewind } from "../chatview/controller/useChatViewRewind";
import { useTrustStatus } from "../chatview/controller/useTrustStatus";
import { useThinkingLevel } from "../chatview/controller/useThinkingLevel";
import { useSidePanelState } from "../chatview/controller/useSidePanelState";
import { useSessionArtifacts } from "../chatview/controller/useSessionArtifacts";
import { useChatViewSession, messagesEqual } from "../chatview/controller/useChatViewSession";
import { useChatViewTimeline } from "../chatview/components/useChatViewTimeline";
import { useChatViewRevision } from "../chatview/controller/useChatViewRevision";
import { ChatViewEmptyState } from "../chatview/components/ChatViewEmptyState";
import {
  useChatViewGlobalShortcuts,
  useChatViewShortcuts,
} from "../chatview/controller/useChatViewShortcuts";
import { useSessionStore, type ChatMessage } from "@app/ui-state/session-store";
import { Skeleton, Spinner } from "@app/ui-primitives";
import { createMarkdownHostConfig } from "@/lib/markdown/markdownHost";
import { useAgentRuntimeConfig, type WorkspaceInfo } from "@app/ui-contract/pi-client";
import { playStatusChime } from "../composer/controller/chimes";
import { useT } from "@app/ui-locale/client";
import type { ComposerProps } from "./Composer";
import { PlanPanel } from "../parts/PlanPanel";
import { SessionTasksPanel } from "../parts/SessionTasksPanel";
import { useRowPanelNav } from "../chatview/controller/useRowPanelNav";
import { TerminalPanel } from "../chatview/components/TerminalPanel";
import { useChatShortcuts } from "../chatview/controller/useChatShortcuts";
import { ToolSidePanel } from "./ToolSidePanel";
import { FindBar } from "./FindBar";
import { useSlotComponents } from "@app/ui-runtime/client";
import { SubagentPanel } from "@app/ui-collaboration";
import {
  VirtualizedMessageList,
  shouldUseVirtualList,
  type VirtualizedHandleType,
} from "./VirtualizedMessageList";
import { LoadingRow } from "./LoadingRow";
import type { TimelineNode } from "@/lib/ui/timelineUtils";
import { useSubagentStore } from "@app/ui-state/subagent-store";
import { useQuestionStore } from "@app/ui-state/question-store";
import { usePermissionStore } from "@app/ui-state/permission-store";
import type { ModelOption } from "@app/ui-workbench";
import type { AgentEntry } from "@app/shared-types";

export { messagesEqual };

const CanvasPanel = lazy(() =>
  import("../canvas/components/CanvasPanel").then((m) => ({ default: m.CanvasPanel })),
);

export function ChatView({
  sessionId: propSessionId,
  onSend,
  onSendContent,
  onCancel,
  modelId,
  autoModelMode,
  models,
  onModelChange,
  onAutoModelModeChange,
  cwd,
  workspaces,
  onSelectWorkspace,
  onRewound,
  onForked,
  onOpenSession,
  onToast,
  onSelectMode,
  onSelectExpert,
  onNavigateConnectors,
  extensionText,
  extensionTextNonce,
  extensionUi,
  rightSidebarVisible = true,
  onOpenSettings,
}: {
  sessionId?: string | null;
  onSend: (text: string) => void;

  onSendContent?: (
    content: Array<
      | { type: "text"; text: string }
      | { type: "image"; mediaType: string; data: string; name?: string }
      | { type: "file"; mediaType: string; data: string; name?: string }
    >,
  ) => void | Promise<void>;
  onCancel: () => void;
  modelId?: string;
  autoModelMode?: boolean;
  models?: ModelOption[];
  onModelChange?: (id: string) => void;
  onAutoModelModeChange?: (enabled: boolean) => void | Promise<void>;
  cwd?: string;
  workspaces?: WorkspaceInfo[];
  onSelectWorkspace?: (cwd: string) => void;
   
  onRewound?: () => void;
   
  onForked?: (newSessionId: string) => void;
   
  onOpenSession?: (sessionId: string, cwd?: string) => void | Promise<void>;
   
  onToast?: (msg: string) => void;
  onSelectMode?: (modeId: string) => void;
  onSelectExpert?: (agent: AgentEntry) => void;
  onNavigateConnectors?: () => void;
  extensionText?: string;
  extensionTextNonce?: number;
  extensionUi?: {
    statuses: Record<string, string>;
    widgets: Record<string, string[]>;
    workingMessage?: string;
    workingVisible?: boolean;
    workingIndicator?: unknown;
    hiddenThinkingLabel?: string;
    toolsExpanded?: boolean;
  };
  rightSidebarVisible?: boolean;
  onOpenSettings?: () => void;
}) {

  const {
    sessionId,
    isForeground,
    messages,
    streaming,
    streamingMessageId,
    error,
    historyLoading,
    plan,
    artifactVersion,
    sessionRecord,
    readOnlySubagent,
    draft,
    activeExpertName,
    activeExpertAvatar,
    switchingWorkspace,
    handleComposerWorkspaceChange,
    handleForkRequest,
    handleComposerEnqueue,
    handleComposerDraftChange,
  } = useChatViewSession({
    propSessionId,
    cwd,
    onSelectWorkspace,
    onForked,
    onToast,
  });

  const [planMode, setPlanMode] = useState(false);

  useEffect(() => {
    if (!isForeground) return;
    const w = window as Window & { __appSetPlanMode?: (v: boolean) => void };
    w.__appSetPlanMode = setPlanMode;
    return () => {
      delete w.__appSetPlanMode;
    };
  }, [isForeground]);

  const [findOpen, setFindOpen] = useState(false);
  const [findHits, setFindHits] = useState<string[]>([]);
  const [findCurrent, setFindCurrent] = useState<string | null>(null);
   
  const [fileChangesOpen, setFileChangesOpen] = useState(false);
   
  const [terminalOpen, setTerminalOpen] = useState(false);

  useTrustStatus(cwd);

  const [subagentsOpen, setSubagentsOpen] = useState(false);

  const [SubagentPanelImpl] = useSlotComponents("placeholder.subagent");

  const SubagentPanelResolved = (SubagentPanelImpl ?? SubagentPanel) as typeof SubagentPanel;
  const [teamsOpen, setTeamsOpen] = useState(false);

  const {
    yielded,
    handlePause,
    handleResume,
    handleResumeAndContinue,
  } = useChatViewPauseYield({
    sessionId,
    streaming,
    onCancel,
    onSend,
    onToast,
  });

  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizedListRef = useRef<VirtualizedHandleType | null>(null);
  const handleJumpToTurn = useCallback((id: string, messageIndex: number) => {
    const virtualizedList = virtualizedListRef.current;
    if (virtualizedList) {
      virtualizedList.scrollToIndex(messageIndex, { smooth: true, align: "start" });
      return;
    }
    const message = scrollRef.current?.querySelector<HTMLElement>(`[data-msg-id="${id}"]`);
    message?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  const timelineRowsRef = useRef<HTMLDivElement>(null);
  useRowPanelNav({
    containerRef: timelineRowsRef,
    rowSelector: '[data-testid="toolcall-compact"], [data-testid="toolcall-expanded"]',
  });
   
  const {
    turnStartRef,
    unreadCount,
    setUnreadCount,
    pinnedRef,
    stickScrollRef,
    stickContentRef,
    handleJumpToBottom,
  } = useChatViewStreaming({
    streaming,
    streamingMessageId,
    scrollRef,
    messages,
  });

  const terminalDockTitle = useT("chat.terminal.dockTitle", { name: cwd ? cwd.split("/").pop() || cwd : "" });
  const terminalCloseLabel = useT("chat.terminal.close");

  const { retrying, handleRetry, handleContinueError, handleRetryLast, handleRetryRef, messagesRef } = useChatViewRetry({
    sessionId,
    streaming,
    readOnlySubagent,
    messages,
    onSend,
    onRewound,
    onToast,
  });

  const {
    resendText,
    resendNonce,
    setResendText,
    setResendNonce,
    setEditResendOriginId,
    handleStepRevision,
    handleEditResend,
    handleEditAssistantMessage,
    handleResendAfterAssistantEdit,
  } = useChatViewRevision({ handleRetryRef });

  const composerPrefill = useCallback(
    (text: string) => {
      setResendText(text);
      setResendNonce((n: number) => n + 1);
    },
    [setResendText, setResendNonce],
  );
  useChatShortcuts({
    messages,
    streaming,
    sessionId: sessionId ?? undefined,
    onSend,
    onPause: handlePause,
    onPrefillComposer: composerPrefill,
  });

  const {
    promptIndexByMessageId,
    handleRewindTo,
    handleEditAndResend,
  } = useChatViewRewind({
    sessionId,
    streaming,
    readOnlySubagent,
    messages,
    onSend,
    onRewound,
    onToast,
  });

  const [planOpen, setPlanOpen] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [artifactsOpen, setArtifactsOpen] = useState(false);
  const [fileTreeOpen, setFileTreeOpen] = useState(false);

  const {
    panelOpen,
    setPanelOpen,
    panelMode,
    setPanelMode,
    activeTool,
    previewPath,
    setPreviewPath,
    canvasOpen,
    closeCanvas,
    handleToggleCanvas,
    handleOpenTool,
    handleSelectArtifact,
    handleOpenArtifacts,
    findToolCallStable,
    handleClosePanel,
  } = useSidePanelState({ sessionId, messages, messagesRef });

  const artifacts = useSessionArtifacts({
    sessionId,
    messages,
    messagesRef,
    artifactVersion,
  });

  const questionPendingCount = useQuestionStore((s) => (sessionId ? (s.queues[sessionId]?.length ?? 0) : 0));
  const permissionPendingCount = usePermissionStore((s) => (sessionId ? (s.queues[sessionId]?.length ?? 0) : 0));
  const pendingApprovalCount = questionPendingCount + permissionPendingCount;

  const blockedOnApproval = pendingApprovalCount > 0;

  const liveSubagentCount = useSubagentStore((s) =>
    sessionId ? s.getForSession(sessionId).filter((a) => a.status === "running").length : 0,
  );
  useEffect(() => {
    if (liveSubagentCount > 0) setSubagentsOpen(true);
  }, [liveSubagentCount]);

  const markdownConfig = useMemo(
    () =>
      createMarkdownHostConfig({
        cwd,
        sessionId,
        onToast,
      }),

    [cwd, sessionId],
  );

  const runtimeCfg = useAgentRuntimeConfig();
  const prevStreamingRef = useRef(streaming);
  useEffect(() => {
    const wasStreaming = prevStreamingRef.current;
    prevStreamingRef.current = streaming;
    if (wasStreaming && !streaming) {
      playStatusChime("resultArrives", runtimeCfg);
    }
  }, [streaming, runtimeCfg]);

  const { thinkingLevel, handleThinkingChange } = useThinkingLevel(sessionId, onToast);

  const editComposerProps = useMemo(
    () => ({
      disabled: readOnlySubagent,
      modelId,
      autoModelMode,
      models,
      onModelChange,
      onAutoModelModeChange,
      cwd,
      workspaces,
      onSelectWorkspace: handleComposerWorkspaceChange,
      workspaceLoading: switchingWorkspace !== null,
      thinkingLevel,
      onThinkingChange: handleThinkingChange,
      onToast,
      onSelectMode,
      onSelectExpert,
      onNavigateConnectors,
      onOpenSettings,
      activeExpertName,
      activeExpertAvatar,
    }),
    [
      readOnlySubagent,
      modelId,
      autoModelMode,
      models,
      onModelChange,
      onAutoModelModeChange,
      cwd,
      workspaces,
      handleComposerWorkspaceChange,
      switchingWorkspace,
      thinkingLevel,
      handleThinkingChange,
      onToast,
      onSelectMode,
      onSelectExpert,
      onNavigateConnectors,
      onOpenSettings,
      activeExpertName,
      activeExpertAvatar,
    ],
  );

  const { timeline, renderTimelineNode } = useChatViewTimeline({
    messages,
    streaming,
    streamingMessageId,
    markdownConfig,
    cwd,
    sessionId,
    onToast,
    handleOpenTool,
    handleEditResend,
    setEditResendOriginId,
    handleStepRevision,
    handleInlineResend: handleEditAndResend,
    handleEditAssistantMessage,
    handleResendAfterAssistantEdit,
    handleRetry,
    handleContinueError,
    onOpenSettings,
    turnStartRef,
    findOpen,
    findHits,
    findCurrent,
    promptIndexByMessageId,
    onRewindTo: handleRewindTo,
    allowFork: !readOnlySubagent,
    onForkFromHere: sessionId
      ? () => { void handleForkRequest(); }
      : undefined,
    onCancel,
    editComposerProps,
  });

  const useVirtualList = useMemo(
    () => shouldUseVirtualList(timeline.length),
    [timeline.length],
  );

  const messagesLength = messages.length;

  const { handleKeyDown: handleChatViewKeyDown } = useChatViewShortcuts({
    onToggleFind: () => setFindOpen(true),
    onCloseFind: () => {
      setFindOpen(false);
      setFindHits([]);
      setFindCurrent(null);
    },
    findOpen,
    hasMessages: messages.length > 0,
    onToggleCanvas: handleToggleCanvas,
    onToggleToolPanel: () => {
       
      if (canvasOpen) {
        closeCanvas();
        setPanelOpen(true);
        return;
      }
      setPanelOpen((v) => !v);
    },
  });
   
  useChatViewGlobalShortcuts({
    enabled: messages.length > 0,
    onOpenFind: () => setFindOpen(true),
  });

  const chatViewRef = useRef<HTMLDivElement>(null);
  const chatViewKeyDownRef = useRef(handleChatViewKeyDown);
  chatViewKeyDownRef.current = handleChatViewKeyDown;
  useEffect(() => {
    const node = chatViewRef.current;
    if (!node) return;
    const onKeyDown = (event: KeyboardEvent) => {
      chatViewKeyDownRef.current(
        event as unknown as React.KeyboardEvent<HTMLDivElement>,
      );
    };
    node.addEventListener("keydown", onKeyDown);
    return () => node.removeEventListener("keydown", onKeyDown);
  }, []);
  useEffect(() => {
    if (!findCurrent) return;
    const node = scrollRef.current?.querySelector(
      `[data-msg-id="${findCurrent}"]`,
    );
    node?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [findCurrent]);
 
  // RightSidebar owns the right-side tool launcher cleanly without portal duplication.

  const composerProps: ComposerProps = {
    streaming,
    disabled: readOnlySubagent,
    onSend,
    onSendContent,
    onEnqueue: sessionId ? handleComposerEnqueue : undefined,
    onCancel,
    modelId,
    autoModelMode,
    models,
    onModelChange,
    onAutoModelModeChange,
    cwd,
    workspaces,
    onSelectWorkspace: handleComposerWorkspaceChange,
    workspaceLoading: switchingWorkspace !== null,
    thinkingLevel,
    onThinkingChange: handleThinkingChange,
    onToast,
    draft,
    draftKey: sessionId ?? undefined,
    onDraftChange: sessionId ? handleComposerDraftChange : undefined,
    externalText: resendText,
    externalTextNonce: resendNonce,
    onSelectMode,
    onSelectExpert,
    onNavigateConnectors,
    activeExpertName,
    activeExpertAvatar,
    usageSessionId: sessionId ?? undefined,
    usageMsgCount: messages.length,
    extensionText,
    extensionTextNonce,
  };

  const lastMsg = messages.length > 0 ? messages[messages.length - 1] : undefined;
  const lastMessageHasError = Boolean(lastMsg?.role === "assistant" && lastMsg.error);

  return (
    <div
      ref={chatViewRef}
      className={
        "chatview" +
        (panelOpen && rightSidebarVisible ? " chatview--with-panel" : "") +
        (canvasOpen ? " chatview--with-canvas" : "")
      }

    >
      <div className="chatview__main">
        {null}
        <ChatViewBannerStack
          extensionUi={extensionUi as ExtensionUi | undefined}
          workspaceCwd={cwd}
          error={lastMessageHasError ? null : error}
          canRetry={!!(sessionId && !streaming && messagesRef.current.some((m) => m.role === "user"))}
          onRetry={handleRetryLast}
          onCloseError={() => {
            if (sessionId) useSessionStore.getState().setSessionError(sessionId, null);
            else useSessionStore.getState().setError(null);
          }}
          planMode={planMode}
          plan={plan ?? undefined}
          onPlanExit={() => { }}
          onToast={onToast}
        />
        <FindBar
          messages={messages}
          open={findOpen}
          onClose={() => {
            setFindOpen(false);
            setFindHits([]);
            setFindCurrent(null);
          }}
          onHitsChange={setFindHits}
          onActiveChange={setFindCurrent}
        />
        <ChatViewScrollStage
          scrollRef={scrollRef}
          onJumpToTurn={handleJumpToTurn}
          stickScrollRef={stickScrollRef}
          stickContentRef={stickContentRef}
          sessionTitle={sessionRecord?.title}
          readOnlySubagent={readOnlySubagent}
          fileChangesOpen={fileChangesOpen}
          subagentsOpen={subagentsOpen}
          teamsOpen={teamsOpen}
          extraToolCards={
            <ChatViewToolCards
              sessionId={sessionId}
              cwd={cwd}
              planOpen={planOpen}
              onClosePlan={() => setPlanOpen(false)}
              tasksOpen={tasksOpen}
              onCloseTasks={() => setTasksOpen(false)}
              fileTreeOpen={fileTreeOpen}
              onCloseFileTree={() => setFileTreeOpen(false)}
              onSelectFile={(p) => {
                setPreviewPath(p);
                setPanelMode("preview");
                setPanelOpen(true);
              }}
              artifactsOpen={artifactsOpen}
              onCloseArtifacts={() => setArtifactsOpen(false)}
              artifacts={artifacts}
              onSelectArtifact={handleSelectArtifact}
              onSend={onSend}
              onToast={onToast}
            />
          }
          timeline={timeline}
          renderNode={renderTimelineNode}
          sessionId={sessionId ?? undefined}
          streaming={streaming}
          useVirtualList={useVirtualList}
          messages={messages}
          cwd={cwd}
          onOpenSession={onOpenSession}
          activeView="live"
          emptyState={
            historyLoading ? (
              <div
                className="chatview__history-loading"
                role="status"
                aria-busy="true"
                aria-label="Loading conversation"
                data-testid="chatview-history-loading"
              >
                <Spinner size={24} label="Loading conversation" />
              </div>
            ) : (
              <ChatViewEmptyState
                cwd={cwd}
                onSelectPrompt={readOnlySubagent ? undefined : onSend}
              />
            )
          }
          timelineList={
            <div ref={timelineRowsRef} className="chatview__timeline-rows">
              {useVirtualList ? (
                <VirtualizedMessageList
                  timeline={timeline as TimelineNode[]}
                  scrollRef={scrollRef as React.RefObject<HTMLElement>}
                  renderItem={renderTimelineNode}
                  handleRef={virtualizedListRef}
                />
              ) : (
                timeline.map((node, index) => renderTimelineNode({ node, index }))
              )}
              {null}
              {streaming && !streamingMessageId && <LoadingRow />}
            </div>
          }
          SubagentPanelImpl={SubagentPanelResolved as React.ComponentType<{
            messages: ChatMessage[];
            cwd?: string;
            onOpenSession?: (sessionId: string, cwd?: string) => void | Promise<void>;
          }>}
          unreadCount={unreadCount}
          onJumpToBottom={handleJumpToBottom}
        />
        {null}
        {terminalOpen && cwd && (
          <div className="chatview__terminal-dock" data-testid="terminal-dock">
            <div className="chatview__terminal-dock-head">
              <span className="chatview__terminal-dock-title">{terminalDockTitle}</span>
              <button
                type="button"
                className="chatview__terminal-dock-close"
                aria-label={terminalCloseLabel}
                onClick={() => setTerminalOpen(false)}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <TerminalPanel cwd={cwd} />
          </div>
        )}
        {null}
        <ChatViewFooter
          sessionId={sessionId}
          cwd={cwd}
          readOnlySubagent={readOnlySubagent}
          yielded={yielded}
          onResume={handleResume}
          onResumeAndContinue={handleResumeAndContinue}
          pendingApprovalCount={pendingApprovalCount}
          blockedOnApproval={blockedOnApproval}
          composerProps={composerProps}
          onSend={onSend}
          onSendContent={onSendContent}
          messages={messages}
          onRewound={onRewound}
          onOpenFileChanges={(focusPath?: string) => {
            setPanelOpen(false);
            closeCanvas();
            window.dispatchEvent(
              new CustomEvent("app:open-review-panel", {
                detail: { path: focusPath, sessionId: sessionId ?? undefined, toggle: !focusPath },
              }),
            );
          }}
          onToast={onToast}
        />
      </div>

      <ToolSidePanel
        open={panelOpen}
        mode={panelMode}
        toolCall={activeTool}
        artifacts={artifacts}
        previewPath={previewPath}
        cwd={cwd}
        messages={messages}
        sessionId={sessionId ?? undefined}
        onToast={onToast}
        onClose={handleClosePanel}
        onSelectTool={handleOpenTool}
        onSelectArtifact={handleSelectArtifact}
        onOpenArtifacts={handleOpenArtifacts}
        findToolCall={findToolCallStable}
        planContent={
          <PlanPanel sessionId={sessionId ?? undefined} onSend={onSend} onToast={onToast} />
        }
        tasksContent={
          <SessionTasksPanel sessionId={sessionId ?? undefined} onToast={onToast} />
        }
      />

      {null}
      {canvasOpen && (
        <Suspense
          fallback={
            <div className="canvas-panel__loading" role="status" aria-busy="true" aria-label="Loading">
              <Skeleton count={5} height={22} />
            </div>
          }
        >
          <CanvasPanel />
        </Suspense>
      )}
    </div>
  );
}
