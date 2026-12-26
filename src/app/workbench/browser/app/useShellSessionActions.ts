/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { localize } from "@app/nls";
import {
  agentSessionMessages,
  folderTrustIsTrusted,
  ninsorAgentBackgroundDetach,
  ninsorAgentBackgroundRead,
  ninsorAgentCancel,
  ninsorAgentCreateWorkspace,
  ninsorAgentListSessions,
  ninsorAgentListWorkspaceRegistry,
  ninsorAgentLoadSession,
  ninsorAgentRenameSession,
  ninsorAgentSend,
  ninsorAgentSendContent,
  ninsorAgentSetModel,
  sessionEntriesToChatMessages,
  sessionFileDecisions,
  type InitResult,
  type WorkspaceInfo,
} from "@app/contract/ninsorAgentClient";
import { invoke, isElectronBridgeUnavailable } from "@app/platform/electronApi";
import { friendlyError } from "@app/platform/errorFormat";
import { withTrace, generateTrace } from "@app/loggingRenderer";
import {
  markSessionTurnCancelled,
  useSessionStore,
  type UserContentPart,
} from "@app/state/sessionStore";
import { useFileReviewStore } from "@app/state/fileReviewStore";
import { useSessionsStore } from "@/stores/sessionsStore";
import { useFeedbackStore } from "@app/state/feedbackStore";
import { usePendingExpertStore } from "@app/state/pendingExpertStore";
import { useProjectsStore, type ProjectMeta } from "@app/state/projectsStore";
import type { useOptimisticNewSession } from "@/hooks/useOptimisticNewSession";
import { composeDiscoverBody, newSessionFlow } from "@/lib/agent/newSessionFlow";
import { abandonInFlightStream } from "@/lib/agent/abandonStream";
import { findPaneBySessionId, useSplitPaneStore } from "@/layout/splitPaneController";
import { reportEvent } from "@/lib/telemetry/telemetryContract";
import { clearRequestedMarketTab, requestMarketTab } from "@app/agentRpc/navigation/marketTab";
import type { AgentEntry } from "@app/sharedTypes";
import type { UseAgentSessionReturn } from "@/hooks/useAgentSession";
import {
  ACTIVE_SESSION_STORAGE_KEY,
  STREAM_DEBUG,
  appLogger,
  extractMarkdownBody,
} from "./shellHelpers";
import type { ToastOptions } from "./types";

export interface UseShellSessionActionsDeps {
  init: InitResult | null;
  currentSessionId: string | undefined;
  currentEntry: { sessionId: string; cwd?: string; title?: string } | undefined;
  currentModelId: string | undefined;
  autoModelMode: boolean;
  cwdRef: MutableRefObject<string>;
  optimisticSession: ReturnType<typeof useOptimisticNewSession>;
  sessionStore: typeof useSessionStore;
  sessionsStore: typeof useSessionsStore;
  sessionEvents: UseAgentSessionReturn;
  setToast: (message: string, opts?: ToastOptions) => void;
  showToast: (message: string) => void;
  notifyBridgeUnavailable: () => void;
  setPlaceholderView: Dispatch<SetStateAction<string | null>>;
  setSwitchingWorkspace: Dispatch<SetStateAction<string | null>>;
  setSelectedWorkspaceCwd: Dispatch<SetStateAction<string | null>>;
  setInit: Dispatch<SetStateAction<InitResult | null>>;
  setWorkspaces: Dispatch<SetStateAction<WorkspaceInfo[]>>;
  setTrustRequest: Dispatch<SetStateAction<{ cwd?: string; reason?: string } | null>>;
  setAutoModelMode: Dispatch<SetStateAction<boolean>>;
  setCurrentModelId: Dispatch<SetStateAction<string | undefined>>;
}

export function useShellSessionActions(deps: UseShellSessionActionsDeps) {
  const {
    init,
    currentSessionId,
    currentEntry,
    currentModelId,
    autoModelMode,
    cwdRef,
    optimisticSession,
    sessionStore,
    sessionsStore,
    sessionEvents,
    setToast,
    showToast,
    notifyBridgeUnavailable,
    setPlaceholderView,
    setSwitchingWorkspace,
    setSelectedWorkspaceCwd,
    setInit,
    setWorkspaces,
    setTrustRequest,
    setAutoModelMode,
    setCurrentModelId,
  } = deps;

  const rollbackOptimisticStart = useCallback(
    (pendingId: string, error: unknown, toastText: string) => {
      sessionStore.getState().setError(friendlyError(error));
      sessionStore.getState().popOptimistic();
      sessionStore.getState().setStreaming(false);
      sessionStore.getState().setSession(null);
      sessionsStore.getState().setCurrent(null);
      sessionsStore.getState().remove(pendingId);
      const paneState = useSplitPaneStore.getState();
      const pendingPane = findPaneBySessionId(paneState.root, pendingId);
      if (pendingPane) paneState.setPaneSession(pendingPane.paneId, null);
      setToast(toastText);
    },
    [sessionStore, sessionsStore, setToast],
  );

  const handleNavigate = useCallback(
    (label: string, options?: { tab?: string }) => {
      localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
      if (options?.tab) requestMarketTab(options.tab);
      else clearRequestedMarketTab();
      setPlaceholderView(label);
      sessionsStore.getState().setCurrent(null);
      sessionStore.getState().reset();
    },
    [cwdRef, init?.cwd, sessionStore, sessionsStore, setPlaceholderView, setSelectedWorkspaceCwd],
  );

  const handleSelectKnowledgeFromSearch = useCallback(
    (entryId: string, url?: string) => {
      localStorage.setItem("app.knowledge.target", JSON.stringify({ entryId, url }));
      handleNavigate("Knowledge Base");
    },
    [handleNavigate],
  );

  const handleOpenProjectFromSidebar = useCallback(
    (projectId: string) => {
      useProjectsStore.getState().setActiveProjectId(projectId);
      handleNavigate("Projects");
    },
    [handleNavigate],
  );

  const handleSendNewForPane = useCallback(
    async (paneId: string, text: string, content?: UserContentPart[]) => {
      if (STREAM_DEBUG) console.log("[App] handleSendNewForPane:", { paneId, text, cwd: cwdRef.current, modelId: currentModelId });
      setPlaceholderView(null);
      useSplitPaneStore.getState().focusPane(paneId);
      const { pendingId, promise } = optimisticSession.ensureNewSession(
        cwdRef.current,
        autoModelMode ? undefined : currentModelId,
        paneId,
      );
      useSplitPaneStore.getState().setPaneSession(paneId, pendingId);
      const optimisticContent = content ?? [{ type: "text" as const, text }];
      sessionStore.getState().pushOptimisticUserContent(optimisticContent);
      sessionStore.getState().setStreaming(true);
      sessionsStore.getState().upsert({ sessionId: pendingId, title: "New Chat", cwd: cwdRef.current, status: "working" });
      const pendingExpert = usePendingExpertStore.getState().expert;
      if (pendingExpert && pendingExpert.prompt) usePendingExpertStore.getState().clear();
      try {
        await newSessionFlow({
          pendingId,
          promise,
          text,
          content: content ? optimisticContent : undefined,
          cwd: cwdRef.current,
          autoModelMode,
          flowDeps: {
            awaitPendingNewSession: () => optimisticSession.awaitPendingNewSession(paneId),
            ...(pendingExpert && pendingExpert.prompt
              ? {
                  persona: {
                    expertId: pendingExpert.expertId,
                    name: pendingExpert.name,
                    source: pendingExpert.source,
                    ...(pendingExpert.avatarLocal !== undefined ? { avatarLocal: pendingExpert.avatarLocal } : {}),
                    prompt: pendingExpert.prompt,
                  },
                }
              : {}),
          },
        });
      } catch (e) {
        rollbackOptimisticStart(
          pendingId,
          e,
          localize("session.createFailed", "Failed to create session: {0}", friendlyError(e)),
        );
      }
    },
    [optimisticSession, sessionStore, sessionsStore, currentModelId, autoModelMode, cwdRef, setPlaceholderView, rollbackOptimisticStart],
  );

  const handleSendNew = useCallback(
    async (text: string, content?: UserContentPart[]) => {
      await handleSendNewForPane(useSplitPaneStore.getState().activePaneId, text, content);
    },
    [handleSendNewForPane],
  );

  const handleSendForSession = useCallback(
    async (targetSessionId: string, text: string) => {
      const traceId = generateTrace();
      withTrace(appLogger, traceId).info("composer.send.current", { sessionId: targetSessionId, textLength: text.length });
      const store = sessionStore.getState();
      const isForeground = store.sessionId === targetSessionId;
      if (isForeground ? store.streaming : store.runningSessionIds.has(targetSessionId)) return;
      const targetCwd = currentEntry?.sessionId === targetSessionId
        ? (currentEntry.cwd || cwdRef.current)
        : cwdRef.current;
      try {
        sessionsStore.getState().upsert({
          sessionId: targetSessionId,
          ...(targetCwd ? { cwd: targetCwd } : {}),
          status: "working",
        });
        if (isForeground) {
          sessionStore.getState().pushOptimisticUser(text);
          sessionStore.getState().setStreaming(true);
        } else {
          sessionStore.getState().pushOptimisticToSession(targetSessionId, [{ type: "text", text }], true);
        }
        if (targetCwd) {
          void invoke("checkpoint:create", {
            sessionId: targetSessionId,
            cwd: targetCwd,
            label: text.slice(0, 60),
          }).catch(() => undefined);
        }
        await ninsorAgentSend(targetSessionId, text, { traceId, autoMode: autoModelMode });
      } catch (e) {
        if (sessionStore.getState().sessionId === targetSessionId) {
          sessionStore.getState().setError(friendlyError(e));
          sessionStore.getState().setStreaming(false);
          sessionStore.getState().popOptimistic();
        } else {
          sessionStore.getState().setSessionError(targetSessionId, friendlyError(e));
          sessionStore.getState().setSessionStreaming(targetSessionId, false);
        }
        sessionsStore.getState().upsert({
          sessionId: targetSessionId,
          ...(targetCwd ? { cwd: targetCwd } : {}),
          status: "failed",
        });
        if (isElectronBridgeUnavailable(e)) notifyBridgeUnavailable();
      }
    },
    [sessionStore, sessionsStore, notifyBridgeUnavailable, autoModelMode, cwdRef, currentEntry],
  );

  const handleSendCurrent = useCallback(
    async (text: string) => {
      if (!currentSessionId) return handleSendNew(text);
      return handleSendForSession(currentSessionId, text);
    },
    [currentSessionId, handleSendNew, handleSendForSession],
  );

  const handleSendContentForSession = useCallback(
    async (targetSessionId: string, content: UserContentPart[]) => {
      const traceId = generateTrace();
      const textPart = content.find((c) => c.type === "text");
      const textForLog = textPart?.text ?? "";
      withTrace(appLogger, traceId).info("composer.send.content", { sessionId: targetSessionId, textLength: textForLog.length });
      const store = sessionStore.getState();
      const isForeground = store.sessionId === targetSessionId;
      if (isForeground ? store.streaming : store.runningSessionIds.has(targetSessionId)) return;
      const targetCwd = currentEntry?.sessionId === targetSessionId
        ? (currentEntry.cwd || cwdRef.current)
        : cwdRef.current;
      try {
        sessionsStore.getState().upsert({
          sessionId: targetSessionId,
          ...(targetCwd ? { cwd: targetCwd } : {}),
          status: "working",
        });
        if (isForeground) {
          sessionStore.getState().pushOptimisticUserContent(content);
          sessionStore.getState().setStreaming(true);
        } else {
          sessionStore.getState().pushOptimisticToSession(targetSessionId, content, true);
        }
        if (targetCwd) {
          void invoke("checkpoint:create", {
            sessionId: targetSessionId,
            cwd: targetCwd,
            label: (textForLog || "Attachment turn").slice(0, 60),
          }).catch(() => undefined);
        }
        await ninsorAgentSendContent(targetSessionId, content, { traceId, mode: "queue", autoMode: autoModelMode });
      } catch (e) {
        if (sessionStore.getState().sessionId === targetSessionId) {
          sessionStore.getState().setError(friendlyError(e));
          sessionStore.getState().setStreaming(false);
          sessionStore.getState().popOptimistic();
        } else {
          sessionStore.getState().setSessionError(targetSessionId, friendlyError(e));
          sessionStore.getState().setSessionStreaming(targetSessionId, false);
        }
        sessionsStore.getState().upsert({
          sessionId: targetSessionId,
          ...(targetCwd ? { cwd: targetCwd } : {}),
          status: "failed",
        });
        if (isElectronBridgeUnavailable(e)) notifyBridgeUnavailable();
      }
    },
    [sessionStore, sessionsStore, notifyBridgeUnavailable, autoModelMode, cwdRef, currentEntry],
  );

  const handleSendContent = useCallback(
    async (content: UserContentPart[]) => {
      const textPart = content.find((c) => c.type === "text");
      if (!currentSessionId) return handleSendNew(textPart?.text ?? "", content);
      return handleSendContentForSession(currentSessionId, content);
    },
    [currentSessionId, handleSendNew, handleSendContentForSession],
  );

  const handleCancelForSession = useCallback(
    async (targetSessionId: string) => {
      markSessionTurnCancelled(targetSessionId);
      try {
        await ninsorAgentCancel(targetSessionId);
      } catch (e) {
        if (sessionStore.getState().sessionId === targetSessionId) {
          sessionStore.getState().setError(friendlyError(e));
        } else {
          sessionStore.getState().setSessionError(targetSessionId, friendlyError(e));
        }
        if (isElectronBridgeUnavailable(e)) notifyBridgeUnavailable();
      } finally {
        abandonInFlightStream({ sessionId: targetSessionId, reason: localize("session.userCancelled", "Cancelled by user"), status: "completed" });
      }
    },
    [sessionStore, notifyBridgeUnavailable],
  );

  const handleCancel = useCallback(async () => {
    if (!currentSessionId) return;
    await handleCancelForSession(currentSessionId);
  }, [currentSessionId, handleCancelForSession]);

  const handleRenameTitle = useCallback(
    async (newTitle: string) => {
      if (!currentEntry) return;
      try {
        await ninsorAgentRenameSession(currentEntry.sessionId, newTitle, currentEntry.cwd);
        sessionsStore.getState().upsert({ sessionId: currentEntry.sessionId, title: newTitle });
      } catch (e) {
        showToast(localize("session.renameFailed", "Rename failed: {0}", String(e).replace(/^Error:\s*/, "")));
        throw e;
      }
    },
    [currentEntry, sessionsStore, showToast],
  );

  const handleModelChange = useCallback(
    async (modelId: string) => {
      setAutoModelMode(false);
      setCurrentModelId(modelId);
      if (!currentSessionId) return;
      const trySet = () => ninsorAgentSetModel(currentSessionId, modelId);
      try {
        await trySet();
      } catch (e) {
        const msg = String(e);
        if (/incompatible|start_new_session/i.test(msg)) {
          showToast(localize("model.incompatibleSession", "This session cannot switch to that model; please start a new session"));
          return;
        }
        if (/unknown session/i.test(msg)) {
          try {
            await ninsorAgentLoadSession(currentSessionId, currentEntry?.cwd ?? cwdRef.current);
            await trySet();
            return;
          } catch (e2) {
            showToast(localize("model.switchFailed", "Model switch failed: {0}", String(e2).replace(/^Error:\s*/, "")));
            return;
          }
        }
        showToast(localize("model.switchFailed", "Model switch failed: {0}", msg.replace(/^Error:\s*/, "")));
      }
    },
    [currentSessionId, currentEntry, showToast, cwdRef, setAutoModelMode, setCurrentModelId],
  );

  const handleAutoModelModeChange = useCallback(
    async (enabled: boolean) => {
      if (enabled === autoModelMode) return;
      if (!enabled && currentSessionId && currentModelId) {
        const trySet = () => ninsorAgentSetModel(currentSessionId, currentModelId);
        try {
          await trySet();
        } catch (error) {
          const message = String(error);
          if (/unknown session/i.test(message)) {
            try {
              await ninsorAgentLoadSession(currentSessionId, currentEntry?.cwd ?? cwdRef.current);
              await trySet();
            } catch (retryError) {
              showToast(localize("model.switchFailed", "Model switch failed: {0}", String(retryError).replace(/^Error:\s*/, "")));
              return;
            }
          } else {
            showToast(localize("model.switchFailed", "Model switch failed: {0}", message.replace(/^Error:\s*/, "")));
            return;
          }
        }
      }
      setAutoModelMode(enabled);
    },
    [autoModelMode, currentSessionId, currentModelId, currentEntry, showToast, cwdRef, setAutoModelMode],
  );

  const handleSelectWorkspace = useCallback(
    async (newCwd: string) => {
      cwdRef.current = newCwd;
      setSwitchingWorkspace(newCwd);
      setSelectedWorkspaceCwd(newCwd);
      try {
        const created = await ninsorAgentCreateWorkspace(newCwd);
        const selectedCwd = created?.workspace?.cwd ?? created?.workspace?.path ?? newCwd;
        cwdRef.current = selectedCwd;
        setSelectedWorkspaceCwd(selectedCwd);
        // Never overwrite init.cwd or sessionsStore.homeCwd with a selected repo —
        // homeCwd identifies neutral repo-less ("No Repo") sessions only.
        sessionsStore.getState().setExpanded(selectedCwd, true);
        void folderTrustIsTrusted(selectedCwd)
          .then((trusted) => {
            if (!trusted && cwdRef.current === selectedCwd) {
              setTrustRequest((prev) =>
                prev ?? {
                  cwd: selectedCwd,
                  reason: localize(
                    "workspace.trustPromptReason",
                    "Trust this workspace directory to enable integrated terminal, git, and workspace actions.",
                  ),
                },
              );
            }
          })
          .catch(() => undefined);
        const [registry, wsSessions] = await Promise.all([
          ninsorAgentListWorkspaceRegistry(),
          ninsorAgentListSessions(selectedCwd).catch(() => null),
        ]);
        sessionsStore.getState().setWorkspaces(registry.items);
        setWorkspaces(registry.items);
        if (wsSessions) {
          sessionsStore.getState().setWorkspaceSessions(selectedCwd, wsSessions);
        }
      } catch (error) {
        setToast(localize("workspace.unavailable", "Workspace unavailable: {0}", String(error).replace(/^Error:\s*/u, "")), { kind: "warning" });
      } finally {
        setSwitchingWorkspace((current) => (current === newCwd ? null : current));
      }
    },
    [cwdRef, sessionsStore, setInit, setSelectedWorkspaceCwd, setSwitchingWorkspace, setToast, setTrustRequest, setWorkspaces],
  );

  const detachRunningForeground = useCallback((nextSessionId?: string) => {
    const store = sessionStore.getState();
    const previousId = store.sessionId;
    if (!previousId || previousId === nextSessionId) return;
    if (store.streaming || store.runningSessionIds.has(previousId)) {
      void ninsorAgentBackgroundDetach(previousId).catch(() => undefined);
    }
  }, [sessionStore]);

  const handleNewSession = useCallback(() => {
    detachRunningForeground();
    localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
    setPlaceholderView(null);
    sessionsStore.getState().setCurrent(null);
    sessionStore.getState().setSession(null);
    useSplitPaneStore.getState().syncExternalSession(null);
  }, [sessionStore, sessionsStore, setPlaceholderView]);

  const handleGoHome = useCallback(() => {
    detachRunningForeground();
    localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
    setPlaceholderView(null);
    sessionsStore.getState().setCurrent(null);
    sessionStore.getState().setSession(null);
    useSplitPaneStore.getState().syncExternalSession(null);
  }, [sessionStore, sessionsStore, setPlaceholderView]);

  const handleCloseWorkspace = useCallback(() => {
    const neutralCwd = init?.cwd ?? "";
    cwdRef.current = neutralCwd;
    setSelectedWorkspaceCwd(null);
    sessionsStore.getState().setHomeCwd(neutralCwd);
    sessionsStore.getState().setCurrent(null);
    sessionStore.getState().setSession(null);
    useSplitPaneStore.getState().resetSinglePane(null);
    localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
    setPlaceholderView(null);
  }, [cwdRef, init?.cwd, sessionStore, sessionsStore, setPlaceholderView, setSelectedWorkspaceCwd]);

  const handleSelectSession = useCallback(
    async (sessionId: string, sessionCwd?: string) => {
      detachRunningForeground(sessionId);
      void ninsorAgentBackgroundRead(sessionId).catch(() => undefined);
      setPlaceholderView(null);
      if (sessionCwd && sessionCwd.trim()) {
        const neutralNorm = (init?.cwd ?? "").trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
        const nextNorm = sessionCwd.trim().replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
        if (nextNorm && nextNorm !== neutralNorm) {
          cwdRef.current = sessionCwd;
          setSelectedWorkspaceCwd(sessionCwd);
          sessionsStore.getState().setExpanded(sessionCwd, true);
        }
      }
      useSplitPaneStore.getState().syncExternalSession(sessionId);
      sessionsStore.getState().setCurrent(sessionId);
      const isLiveRunning = sessionStore.getState().runningSessionIds.has(sessionId);
      sessionStore.getState().setSession(sessionId);
      if (isLiveRunning && sessionStore.getState().messages.length > 0) {
        void ninsorAgentLoadSession(sessionId, sessionCwd ?? "").catch(() => undefined);
        return;
      }
      sessionStore.getState().setHistoryLoading(sessionId, true);
      try {
        const decisionsPromise = useFileReviewStore.getState().hydratedSessions[sessionId]
          ? Promise.resolve()
          : sessionFileDecisions(sessionId, sessionCwd)
              .then((res) => useFileReviewStore.getState().hydrateSession(sessionId, res.decisions))
              .catch(() => useFileReviewStore.getState().hydrateSession(sessionId, []));
        await ninsorAgentLoadSession(sessionId, sessionCwd ?? "");
        const [entries] = await Promise.all([agentSessionMessages(sessionId), decisionsPromise]);
        const { messages: history } = sessionEntriesToChatMessages(entries);
        useSessionStore.getState().loadHistoryMessages(sessionId, history as unknown as import("@app/state/sessionStore").ChatMessage[]);
      } catch (e) {
        if (sessionStore.getState().sessionId === sessionId) {
          sessionStore.getState().setError(friendlyError(e));
        }
      } finally {
        sessionStore.getState().setHistoryLoading(sessionId, false);
      }
    },
    [cwdRef, init?.cwd, sessionStore, sessionsStore, setPlaceholderView, setSelectedWorkspaceCwd],
  );

  const handleRewound = useCallback(async () => {
    const id = sessionStore.getState().sessionId;
    if (!id) return;
    sessionStore.getState().setHistoryLoading(id, true);
    try {
      await ninsorAgentLoadSession(id, cwdRef.current);
      const entries = await agentSessionMessages(id);
      const { messages: history } = sessionEntriesToChatMessages(entries);
      useSessionStore.getState().loadHistoryMessages(id, history as unknown as import("@app/state/sessionStore").ChatMessage[]);
    } catch (e) {
      sessionStore.getState().setError(friendlyError(e));
    } finally {
      sessionStore.getState().setHistoryLoading(id, false);
    }
  }, [cwdRef, sessionStore]);

  const handleForked = useCallback(
    (newId: string) => {
      const cwd = cwdRef.current;
      const oldId = sessionStore.getState().sessionId;
      setPlaceholderView(null);
      sessionsStore.getState().setCurrent(newId);
      sessionsStore.getState().upsert({ sessionId: newId, title: "Forked Chat", cwd });
      sessionStore.getState().setSession(newId);
      useSplitPaneStore.getState().syncExternalSession(newId);
      if (oldId && oldId !== newId) useFeedbackStore.getState().renameSession(oldId, newId);
      void ninsorAgentLoadSession(newId, cwd).catch((e) => sessionStore.getState().setError(friendlyError(e)));
    },
    [cwdRef, sessionStore, sessionsStore, setPlaceholderView],
  );

  const handleStartWithExpert = useCallback(
    (agent: AgentEntry, _meta?: { expertId?: string; source?: string }) => {
      const promptBody = agent.raw ? extractMarkdownBody(agent.raw) : agent.description ?? "";
      usePendingExpertStore.getState().set({
        name: agent.name,
        prompt: promptBody,
        description: agent.description ?? agent.name,
        expertId: _meta?.expertId ?? agent.name,
        source: _meta?.source ?? agent.scope ?? "local",
      });
      handleGoHome();
    },
    [handleGoHome],
  );

  const handleLaunchDiscover = useCallback(
    async (prompt: string, agent?: AgentEntry) => {
      const cwd = cwdRef.current;
      const body = composeDiscoverBody(prompt, agent);
      setPlaceholderView(null);
      const { pendingId, promise } = optimisticSession.ensureNewSession(cwd);
      sessionStore.getState().pushOptimisticUser(body);
      sessionStore.getState().setStreaming(true);
      sessionsStore.getState().upsert({ sessionId: pendingId, title: agent ? agent.name : "New Chat", cwd, status: "working" });
      try {
        await newSessionFlow({ pendingId, promise, text: body, cwd, autoModelMode, flowDeps: { awaitPendingNewSession: optimisticSession.awaitPendingNewSession } });
      } catch (e) {
        rollbackOptimisticStart(pendingId, e, localize("session.launchFailed", "Failed to start: {0}", friendlyError(e)));
      }
    },
    [autoModelMode, cwdRef, optimisticSession, rollbackOptimisticStart, sessionStore, sessionsStore, setPlaceholderView],
  );

  const handleStartProject = useCallback(
    async (project: ProjectMeta) => {
      if (project.cwd) cwdRef.current = project.cwd;
      const cwd = cwdRef.current;
      const seed = project.instructions?.trim() ? project.instructions : localize("project.defaultSeed", 'Let\'s get started on the "{0}" project.', project.name);
      setPlaceholderView(null);
      const { pendingId, promise } = optimisticSession.ensureNewSession(cwd);
      sessionStore.getState().pushOptimisticUser(seed);
      sessionStore.getState().setStreaming(true);
      sessionsStore.getState().upsert({ sessionId: pendingId, title: project.name, cwd, status: "working" });
      try {
        await newSessionFlow({
          pendingId,
          promise,
          text: seed,
          cwd,
          autoModelMode,
          flowDeps: {
            awaitPendingNewSession: optimisticSession.awaitPendingNewSession,
            projectSeed: { id: project.id, name: project.name, instructions: project.instructions },
            registerProjectConversation: true,
          },
        });
      } catch (e) {
        rollbackOptimisticStart(pendingId, e, localize("project.startFailed", "Failed to start project: {0}", friendlyError(e)));
      }
    },
    [autoModelMode, cwdRef, optimisticSession, rollbackOptimisticStart, sessionStore, sessionsStore, setPlaceholderView],
  );

  const handleStartProjectConversation = useCallback(
    async (projectId: string, message?: string) => {
      const project = useProjectsStore.getState().projects.find((p) => p.id === projectId);
      if (!project) return;
      const cwd = project.cwd || cwdRef.current;
      const title = localize("project.chatTitle", "{0} Chat", project.name);
      setPlaceholderView(null);
      const { pendingId, promise } = optimisticSession.ensureNewSession(cwd);
      sessionStore.getState().setStreaming(true);
      sessionsStore.getState().upsert({ sessionId: pendingId, title, cwd, status: message ? "working" : "pending" });
      if (message) sessionStore.getState().pushOptimisticUser(message);
      try {
        await newSessionFlow({
          pendingId,
          promise,
          text: message ?? "",
          cwd,
          autoModelMode,
          flowDeps: {
            awaitPendingNewSession: optimisticSession.awaitPendingNewSession,
            projectSeed: { id: project.id, name: project.name, instructions: project.instructions },
            registerProjectConversation: true,
          },
        });
      } catch (e) {
        rollbackOptimisticStart(pendingId, e, localize("project.createChatFailed", "Failed to create project conversation: {0}", friendlyError(e)));
      }
    },
    [autoModelMode, cwdRef, optimisticSession, rollbackOptimisticStart, sessionStore, sessionsStore, setPlaceholderView],
  );

  const handleAgentDied = useCallback(
    ({ reason }: { reason: string }) => {
      console.error("[App] Agent thread died:", reason);
      const focusedSessionId = sessionStore.getState().sessionId;
      const bannerMsg = localize("agent.exitedError", "AI engine exited unexpectedly: {0}", reason);
      sessionStore.getState().setError(bannerMsg);
      reportEvent("agent_died", "error", { reason });
      if (focusedSessionId) {
        abandonInFlightStream({
          sessionId: focusedSessionId,
          reason: `agent-died: ${reason}`,
          error: { message: bannerMsg, code: "provider_error" },
        });
      }
      setToast(localize("agent.exitedReconnecting", "AI engine exited unexpectedly: {0}. Attempting automatic recovery…", reason), {
        kind: "error",
        ttlMs: 0,
        id: "p:agent-died",
        action: {
          label: localize("agent.reconnectNow", "Reconnect"),
          hint: "↵",
          onClick: () => {
            void sessionEvents.resubscribe();
            setToast(localize("agent.reconnectAttempted", "Attempted to reconnect AI engine."), { kind: "info", ttlMs: 3000, id: "agent-died-resub-attempted" });
          },
        },
      });
      setTimeout(() => { void sessionEvents.resubscribe(); }, 1500);
    },
    [sessionEvents, sessionStore, setToast],
  );

  useEffect(() => {
    const onOpenBackgroundSession = (event: Event) => {
      const detail = (event as CustomEvent<{ sessionId?: string; cwd?: string }>).detail;
      if (detail?.sessionId) void handleSelectSession(detail.sessionId, detail.cwd);
    };
    window.addEventListener("app:background-open-session", onOpenBackgroundSession as EventListener);
    return () => window.removeEventListener("app:background-open-session", onOpenBackgroundSession as EventListener);
  }, [handleSelectSession]);

  return {
    handleNavigate,
    handleSelectKnowledgeFromSearch,
    handleOpenProjectFromSidebar,
    handleSendNew,
    handleSendNewForPane,
    handleSendCurrent,
    handleSendForSession,
    handleSendContent,
    handleSendContentForSession,
    handleCancel,
    handleCancelForSession,
    handleRenameTitle,
    handleModelChange,
    handleAutoModelModeChange,
    handleSelectWorkspace,
    handleNewSession,
    handleGoHome,
    handleCloseWorkspace,
    handleSelectSession,
    handleRewound,
    handleForked,
    handleStartWithExpert,
    handleLaunchDiscover,
    handleStartProject,
    handleStartProjectConversation,
    handleAgentDied,
  };
}
