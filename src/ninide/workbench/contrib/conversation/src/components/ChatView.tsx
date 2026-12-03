/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Suspense, lazy, useEffect, useMemo, useRef, useState, useCallback, useSyncExternalStore } from "react";
import { shallow } from "zustand/shallow";
import {
  ChatViewBannerStack,
  type ExtensionUi,
} from "../chatview/components/ChatViewBannerStack";
import { ChatViewScrollStage } from "../chatview/components/ChatViewScrollStage";
import { ChatViewFooter } from "../chatview/components/ChatViewFooter";
import { useChatViewPauseYield } from "../chatview/controller/useChatViewPauseYield";
import { useChatViewStreaming } from "../chatview/controller/useChatViewStreaming";
import { useChatViewRetry } from "../chatview/controller/useChatViewRetry";
import { useChatViewRewind } from "../chatview/controller/useChatViewRewind";
import { useChatViewTimeline } from "../chatview/components/useChatViewTimeline";
import { useChatViewRevision } from "../chatview/controller/useChatViewRevision";
import { ChatViewEmptyState } from "../chatview/components/ChatViewEmptyState";
import {
  useChatViewGlobalShortcuts,
  useChatViewShortcuts,
} from "../chatview/controller/useChatViewShortcuts";
import { useSessionStore, type ChatMessage, type ToolCallView } from "@ninide/ui-state/session-store";
import { Skeleton } from "@ninide/ui-primitives";
import { useSessionsStore } from "@/stores/sessionsStore";
import { createMarkdownHostConfig } from "@/lib/markdown/markdownHost";
import { piListSessions, piSetThinkingLevel, sessionFork, tasksListForSession } from "@ninide/ui-contract/pi-client";
import { useT } from "@ninide/ui-locale/client";
import { FileTreeView, BrowserPreview } from "@ninide/ui-workbench";
import { confirm, invoke, listenSafe } from "@ninide/platform/electron-api";
import {
  collectSessionArtifacts,
  findToolCall,
  type SessionArtifact,
} from "@/lib/agent/sessionArtifacts";
import { MessageItem } from "./MessageItem";
import { Composer } from "./Composer";
import type { ComposerProps } from "./Composer";
import { ConversationBody } from "./conversationSlots";
import { ConversationViewOutlet } from "./conversationView";
import { PlanPanel, SessionTasksPanel } from "@ninide/ui-automation";
import { useRowPanelNav } from "../chatview/controller/useRowPanelNav";
import { TerminalPanel } from "../chatview/components/TerminalPanel";
import { useChatShortcuts } from "../chatview/controller/useChatShortcuts";
import { PermissionInlineCard } from "@ninide/ui-dialogs";
import { QuestionInlineCard } from "./QuestionInlineCard";
import { ToolSidePanel, type ToolSidePanelMode } from "./ToolSidePanel";
import { FindBar } from "./FindBar";
import { useSlotComponents } from "@ninide/ui-runtime/client";
import { SubagentPanel } from "@ninide/ui-collaboration";
import { useMessageQueueStore } from "@/stores/messageQueueStore";
import {
  VirtualizedMessageList,
  shouldUseVirtualList,
} from "./VirtualizedMessageList";
import { LoadingRow } from "./LoadingRow";
import type { TimelineNode } from "@/lib/ui/timelineUtils";
import { useSubagentStore } from "@ninide/ui-state/subagent-store";
import { useQuestionStore } from "@ninide/ui-state/question-store";
import { usePermissionStore } from "@ninide/ui-state/permission-store";
import { useCanvasStore } from "@ninide/ui-state/canvas-store";

import type { ModelOption, ThinkingLevel } from "@ninide/ui-workbench";
import type { AgentEntry, SessionTask } from "@ninide/shared-types";
import type { WorkspaceInfo } from "@ninide/ui-contract/pi-client";
import { getRendererPluginRuntime } from "@/lib/runtime/rendererPluginRuntime";
import type { DeepSeekSessionListSnapshot } from "@ninide/renderer-host";

const CanvasPanel = lazy(() =>
  import("../canvas/components/CanvasPanel").then((m) => ({ default: m.CanvasPanel })),
);

const EMPTY_RENDERER_SESSION_SNAPSHOT: DeepSeekSessionListSnapshot = {
  items: [],
  byId: {},
  current: undefined,
  state: "idle",
  phase: "pending",
  subagentsByParent: {},
  jobsBySession: {},
  currentAddress: undefined,
  subagentBreadcrumb: [],
  error: undefined,
};

export function messagesEqual(a: ChatMessage[], b: ChatMessage[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function ChatView({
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

  const messages = useSessionStore(
    (s) => s.messages,
    messagesEqual,
  );
  const streaming = useSessionStore((s) => s.streaming);
  const streamingMessageId = useSessionStore((s) => s.streamingMessageId);
  const error = useSessionStore((s) => s.error);
  const historyLoading = useSessionStore((s) => s.historyLoading);
  const plan = useSessionStore((s) => s.plan);
  const sessionId = useSessionStore((s) => s.sessionId);

  const [planMode, setPlanMode] = useState(false);
   
  useEffect(() => {
    const w = window as Window & { __ninideSetPlanMode?: (v: boolean) => void };
    w.__ninideSetPlanMode = setPlanMode;
    return () => {
      delete w.__ninideSetPlanMode;
    };
  }, []);
  const [piSubagentMode, setPiSubagentMode] = useState<"one-shot" | "continuable" | undefined>();
  const rendererRuntime = getRendererPluginRuntime();
  const rendererSessionSnapshot = useSyncExternalStore(
    (listener) => {
      const service = rendererRuntime.context.get("sessions") as {
        list?: { subscribe?: (callback: () => void) => () => void };
      } | undefined;
      return service?.list?.subscribe?.(listener) ?? (() => undefined);
    },
    () => {
      const service = rendererRuntime.context.get("sessions") as {
        list?: { getSnapshot?: () => DeepSeekSessionListSnapshot };
      } | undefined;
      return service?.list?.getSnapshot?.() ?? EMPTY_RENDERER_SESSION_SNAPSHOT;
    },
    () => EMPTY_RENDERER_SESSION_SNAPSHOT,
  );
  const sessionRecord = sessionId ? rendererSessionSnapshot.byId[sessionId] : undefined;
  useEffect(() => {

    setPiSubagentMode(undefined);
    if (!sessionId || sessionId.startsWith("__pending_")) {

      return;
    }
    let disposed = false;
    const effectiveCwd = (cwd ?? "").trim();
    if (!effectiveCwd) return;
    void piListSessions(effectiveCwd).then((items) => {
      if (!disposed) setPiSubagentMode(items.find((item) => item.sessionId === sessionId)?.subagentMode);
    }).catch(() => {
      if (!disposed) setPiSubagentMode(undefined);
    });
    return () => { disposed = true; };
  }, [cwd, sessionId]);
  const oneShotCatalogEntry = sessionId
    ? Object.values(rendererSessionSnapshot.subagentsByParent).some((catalog) =>
        catalog.entries.some((entry) => entry.kind === "child" && entry.id === sessionId && entry.mode === "one-shot"),
      )
    : false;
  const readOnlySubagent = piSubagentMode === "one-shot"
    || sessionRecord?.subagentMode === "one-shot"
    || oneShotCatalogEntry
    || (rendererSessionSnapshot.currentAddress?.childSessionId === sessionId
      && rendererSessionSnapshot.currentAddress.mode === "one-shot");
   
  const [findOpen, setFindOpen] = useState(false);
  const [findHits, setFindHits] = useState<string[]>([]);
  const [findCurrent, setFindCurrent] = useState<string | null>(null);
   
  const [fileChangesOpen, setFileChangesOpen] = useState(false);
   
  const [terminalOpen, setTerminalOpen] = useState(false);

  const [cwdTrusted, setCwdTrusted] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setCwdTrusted(false);
    if (!cwd) return;

    const query = () =>
      invoke("folder-trust:is-trusted", cwd)
        .then((trusted) => {
          if (!cancelled) setCwdTrusted(Boolean(trusted));
          return Boolean(trusted);
        })
        .catch(() => false);
    let timer: ReturnType<typeof setInterval> | null = null;
    void query().then((trusted) => {
      if (!trusted && !cancelled) timer = setInterval(() => void query(), 5_000);
    });
    const onTrustChanged = () => {
      void query();
    };
    window.addEventListener("ninide:folder-trust-changed", onTrustChanged);
    return () => {
      cancelled = true;
      window.removeEventListener("ninide:folder-trust-changed", onTrustChanged);
      if (timer) clearInterval(timer);
    };
  }, [cwd]);

  interface SnapshotArtifactEntry {
    path: string;
    name: string;
    revisions: number;
    tools: string[];
    lastTouchedAt: number;
  }
  const [snapshotArtifacts, setSnapshotArtifacts] = useState<SnapshotArtifactEntry[]>([]);
  useEffect(() => {
    let cancelled = false;
    setSnapshotArtifacts([]);
    if (!sessionId) return;
    void invoke<{ artifacts?: SnapshotArtifactEntry[] }>("artifacts:index", { sessionId })
      .then((result) => {
        if (!cancelled) setSnapshotArtifacts(Array.isArray(result?.artifacts) ? result.artifacts : []);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [sessionId]);
   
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
    handleJumpToBottom,
  } = useChatViewStreaming({
    streaming,
    streamingMessageId,
    scrollRef,
    messages,
  });

  const setDraft = useSessionsStore((s) => s.setDraft);
  const draft = useSessionsStore((s) =>
    sessionId ? s.drafts[sessionId] ?? "" : ""
  );

  const { activeExpertName, activeExpertAvatar } = useSessionsStore(
    (s) => {
      if (!sessionId) return { activeExpertName: undefined, activeExpertAvatar: undefined };
      const entry =
        s.independent.find((x) => x.sessionId === sessionId) ??
        Object.values(s.workspaceSessions).flat().find((x) => x.sessionId === sessionId);
      return {
        activeExpertName: entry?.expertName,
        activeExpertAvatar: entry?.expertAvatar,
      };
    },
    shallow,
  );
  const [sessionTasks, setSessionTasks] = useState<SessionTask[]>([]);

  useEffect(() => {
    if (!sessionId) {
      setSessionTasks([]);
      return;
    }
    let cancelled = false;
    tasksListForSession(sessionId)
      .then((tasks) => {
        if (!cancelled) setSessionTasks(tasks);
      })
      .catch(() => {
        if (!cancelled) setSessionTasks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId]);
  const terminalDockTitle = useT("chat.terminal.dockTitle", { name: cwd ? cwd.split("/").pop() || cwd : "" });
  const terminalCloseLabel = useT("chat.terminal.close");

  const {
    retrying,
    handleRetry,
    handleRetryLast,
    handleRetryRef,
    messagesRef,
  } = useChatViewRetry({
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

  const handleForkRequest = useCallback(async () => {
    if (!sessionId || streaming || readOnlySubagent) return;
    const ok = await confirm("Fork conversation from here?", {
      tone: "warning",
      description: "Creates a new branch; original conversation is preserved.",
    });
    if (!ok) return;
    try {
      const newId = await sessionFork(sessionId, cwd);
      onToast?.(`Forked to new session ${newId.slice(0, 8)}`);
      onForked?.(newId);
    } catch (e) {
      onToast?.(`Fork failed: ${String(e).replace(/^Error:\s*/, "")}`);
    }
  }, [sessionId, streaming, readOnlySubagent, cwd, onToast, onForked]);

  const [panelOpen, setPanelOpen] = useState(false);
  const [panelMode, setPanelMode] = useState<ToolSidePanelMode>("tool");
  const [planOpen, setPlanOpen] = useState(false);
  const [tasksOpen, setTasksOpen] = useState(false);
  const [artifactsOpen, setArtifactsOpen] = useState(false);
  const [fileTreeOpen, setFileTreeOpen] = useState(false);
  const [browserOpen, setBrowserOpen] = useState(false);
  const [browserUrl, setBrowserUrl] = useState("");
  const [activeTool, setActiveTool] = useState<ToolCallView | null>(null);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const canvasOpen = useCanvasStore((s) => s.open);
  const canvasTabs = useCanvasStore((s) => s.tabs);
  const closeCanvas = useCanvasStore((s) => s.close);
  const openCanvasTab = useCanvasStore((s) => s.openTab);
  useEffect(() => {
    if (canvasOpen) setPanelOpen(false);
  }, [canvasOpen]);
   
  useEffect(() => {
    if (panelOpen) closeCanvas();
  }, [panelOpen]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenSafe<{ url?: string }>("browser://open-request", (event) => {
      if (disposed) return;
      const targetUrl = typeof event.payload?.url === "string" ? event.payload.url.trim() : "";
      if (targetUrl) setBrowserUrl(targetUrl);
      setBrowserOpen(true);
    }).then((cleanup) => {
      if (disposed) cleanup?.();
      else unlisten = cleanup ?? undefined;
    }).catch(() => undefined);
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const handleToggleCanvas = useCallback(() => {
    if (useCanvasStore.getState().open) {
      useCanvasStore.getState().close();
      return;
    }
    const state = useCanvasStore.getState();
    const last = state.tabs[state.tabs.length - 1];
    if (last) {
      state.openTab(last);
      return;
    }
    openCanvasTab({
      canvasId: `canvas-${sessionId ?? "draft"}`,
      kind: "markdown",
      title: "New Canvas",
      content: "",
    });
  }, [openCanvasTab, sessionId]);

  const [switchingWorkspace, setSwitchingWorkspace] = useState<string | null>(null);

  const handleComposerWorkspaceChange = useCallback(
    (next: string) => {

      setSwitchingWorkspace(next);
      if (!onSelectWorkspace) return;
      Promise.resolve(onSelectWorkspace(next))
        .catch(() => {
           
        })
        .finally(() => setSwitchingWorkspace(null));
    },
    [onSelectWorkspace],
  );

  const artifactFingerprint = useMemo(() => {
    let lastToolKey = "";
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role !== "assistant") continue;
      for (let j = m.parts.length - 1; j >= 0; j--) {
        const p = m.parts[j];
        if (p.kind === "tool_call") {
          lastToolKey = `${m.parts.length}:${p.toolCall.toolCallId}:${p.toolCall.status}`;
          break;
        }
      }
      if (lastToolKey) break;
    }
    return `${messages.length}|${lastToolKey}`;
  }, [messages]);
  const artifacts = useMemo(() => {
    const transcriptArtifacts = collectSessionArtifacts(messages);

    const seen = new Set(transcriptArtifacts.map((a) => a.path.replace(/\\/g, "/").toLowerCase()));
    const fromSnapshots = snapshotArtifacts
      .filter((entry) => !seen.has(entry.path.replace(/\\/g, "/").toLowerCase()))
      .map((entry) => ({
        id: `snapshot:${entry.path}`,
        path: entry.path,
        kind: "file",
        title: entry.name,
        toolCallId: "",
        status: "completed" as const,
      }));
    return [...transcriptArtifacts, ...fromSnapshots];
  }, [artifactFingerprint, messages, snapshotArtifacts]);

  const questionQueues = useQuestionStore((s) => s.queues);
  const permissionQueues = usePermissionStore((s) => s.queues);
  const pendingApprovalCount =
    (sessionId ? (questionQueues[sessionId]?.length ?? 0) : 0) +
    (sessionId ? (permissionQueues[sessionId]?.length ?? 0) : 0);
   
  const blockedOnApproval = pendingApprovalCount > 0;

  useEffect(() => {
    if (!activeTool) return;
    const fresh = findToolCall(messages, activeTool.toolCallId);
    if (fresh && fresh !== activeTool) setActiveTool(fresh);
  }, [messages, activeTool]);

  useEffect(() => {
    setPanelOpen(false);
    setActiveTool(null);
    setPreviewPath(null);
  }, [sessionId]);

  const liveSubagentCount = useSubagentStore((s) =>
    sessionId ? s.getForSession(sessionId).filter((a) => a.status === "running").length : 0,
  );
  useEffect(() => {
    if (liveSubagentCount > 0) setSubagentsOpen(true);
  }, [liveSubagentCount]);

  const handleOpenTool = useCallback((tc: ToolCallView) => {
    setActiveTool(tc);
    setPreviewPath(null);
    setPanelMode("tool");
    setPanelOpen(true);
  }, []);

  const handleSelectArtifact = useCallback((a: SessionArtifact) => {
    setPreviewPath(a.path);
    setPanelMode("preview");
    setPanelOpen(true);
  }, []);

  const handleOpenArtifacts = useCallback(() => {
    setPanelMode("artifacts");
    setPanelOpen(true);
  }, []);

  useEffect(() => {
    const onOpenFile = (event: Event) => {
      const filePath = (event as CustomEvent<{ path?: string }>).detail?.path;
      if (!filePath) return;
      setPreviewPath(filePath);
      setPanelMode("preview");
      setPanelOpen(true);
    };
    window.addEventListener("ninide:open-file", onOpenFile);
    return () => window.removeEventListener("ninide:open-file", onOpenFile);
  }, []);

  const findToolCallStable = useCallback(
    (id: string) => findToolCall(messagesRef.current, id),
    [sessionId],
  );

  const handleClosePanel = useCallback(() => {
    setPanelOpen(false);
  }, []);

  const handleComposerEnqueue = useCallback(
    (text: string) => {
      if (!sessionId) return;
      useMessageQueueStore.getState().enqueue(sessionId, text);
      onToast?.("Added to message queue");
    },
    [sessionId, onToast],
  );

  const handleComposerDraftChange = useCallback(
    (text: string) => {
      if (!sessionId) return;
      setDraft(sessionId, text);
    },
    [sessionId, setDraft],
  );

  const markdownConfig = useMemo(
    () =>
      createMarkdownHostConfig({
        cwd,
        sessionId,
        onToast,
      }),

    [cwd, sessionId],
  );

  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>(() => {
    try {
      const saved = window.localStorage.getItem("ninide.thinkingLevel");
      if (saved === "off" || saved === "minimal" || saved === "low" || saved === "medium" || saved === "high" || saved === "xhigh") {
        return saved;
      }
    } catch {}
    return "medium";
  });
  const handleThinkingChange = useCallback(
    (next: ThinkingLevel) => {
      if (next === thinkingLevel) return;
      const prev = thinkingLevel;
      setThinkingLevel(next);
      try {
        window.localStorage.setItem("ninide.thinkingLevel", next);
      } catch {}
      if (!sessionId) return;
      piSetThinkingLevel(sessionId, next).catch(() => {
        setThinkingLevel(prev);
        onToast?.("Failed to toggle reasoning effort");
      });
    },
    [sessionId, thinkingLevel, onToast],
  );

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
          onCloseError={() => useSessionStore.getState().setError(null)}
          planMode={planMode}
          plan={plan ?? undefined}
          onPlanExit={() => { }}
          onToast={onToast}
        />
        {null}
        {null}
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
          sessionTitle={sessionRecord?.title}
          readOnlySubagent={readOnlySubagent}
          fileChangesOpen={fileChangesOpen}
          subagentsOpen={subagentsOpen}
          teamsOpen={teamsOpen}
          extraToolCards={
            <>
              {planOpen && (
                <section className="chatview__tool-card" aria-label="Plan">
                  <header className="chatview__tool-card-head">
                    <span className="chatview__tool-card-title">Plan</span>
                    <button type="button" className="chatview__tool-card-close" aria-label="Close Plan" onClick={() => setPlanOpen(false)}>✕</button>
                  </header>
                  <div className="chatview__tool-card-body">
                    <PlanPanel sessionId={sessionId ?? undefined} onSend={onSend} onToast={onToast} />
                  </div>
                </section>
              )}
              {tasksOpen && (
                <section className="chatview__tool-card" aria-label="Tasks">
                  <header className="chatview__tool-card-head">
                    <span className="chatview__tool-card-title">Tasks</span>
                    <button type="button" className="chatview__tool-card-close" aria-label="Close Tasks" onClick={() => setTasksOpen(false)}>✕</button>
                  </header>
                  <div className="chatview__tool-card-body">
                    <SessionTasksPanel sessionId={sessionId ?? undefined} onToast={onToast} />
                  </div>
                </section>
              )}
              {fileTreeOpen && cwd && (
                <section className="chatview__tool-card" aria-label="Files">
                  <header className="chatview__tool-card-head">
                    <span className="chatview__tool-card-title">Files</span>
                    <button type="button" className="chatview__tool-card-close" aria-label="Close Files" onClick={() => setFileTreeOpen(false)}>✕</button>
                  </header>
                  <div className="chatview__tool-card-body chatview__tool-card-body--tall">
                    <FileTreeView
                      rootPath={cwd}
                      onFileSelect={(p) => {
                        setPreviewPath(p);
                        setPanelMode("preview");
                        setPanelOpen(true);
                      }}
                    />
                  </div>
                </section>
              )}
              {browserOpen && (
                <section className="chatview__tool-card" aria-label="Browser">
                  <header className="chatview__tool-card-head">
                    <span className="chatview__tool-card-title">Browser</span>
                    <button type="button" className="chatview__tool-card-close" aria-label="Close Browser" onClick={() => setBrowserOpen(false)}>✕</button>
                  </header>
                  <div className="chatview__tool-card-body chatview__tool-card-body--tall">
                    <BrowserPreview url={browserUrl} onUrlChange={setBrowserUrl} />
                  </div>
                </section>
              )}
              {artifactsOpen && (
                <section className="chatview__tool-card" aria-label="Artifacts">
                  <header className="chatview__tool-card-head">
                    <span className="chatview__tool-card-title">Artifacts ({artifacts.length})</span>
                    <button type="button" className="chatview__tool-card-close" aria-label="Close Artifacts" onClick={() => setArtifactsOpen(false)}>✕</button>
                  </header>
                  <div className="chatview__tool-card-body">
                    {artifacts.length === 0 ? (
                      <div className="chatview__tool-card-empty">No artifacts in this session</div>
                    ) : (
                      <ul className="chatview__artifact-card-list">
                        {artifacts.map((art) => (
                          <li key={art.path}>
                            <button
                              type="button"
                              className="chatview__artifact-card-item"
                              onClick={() => handleSelectArtifact(art)}
                            >
                              {art.path.replace(/\\/g, "/").split("/").pop() || art.path}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </section>
              )}
            </>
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
              <div className="chatview__history-loading" role="status" aria-busy="true">
                <Skeleton count={5} height={28} />
              </div>
            ) : (
              <ChatViewEmptyState />
            )
          }
          timelineList={
            <div ref={timelineRowsRef} className="chatview__timeline-rows">
              {useVirtualList ? (
                <VirtualizedMessageList
                  timeline={timeline as TimelineNode[]}
                  scrollRef={scrollRef as React.RefObject<HTMLElement>}
                  renderItem={renderTimelineNode}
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
                ✕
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
          messages={messages}
          onRewound={onRewound}
          onOpenFileChanges={() => setFileChangesOpen((open) => !open)}
          onToast={onToast}
        />
      </div>

      <ToolSidePanel
        open={panelOpen && rightSidebarVisible}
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
