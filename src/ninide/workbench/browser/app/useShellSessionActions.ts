/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { localize } from "@ninide/nls";
import {
  agentSessionMessages,
  folderTrustIsTrusted,
  piCancel,
  piCreateWorkspace,
  piListSessions,
  piListWorkspaceRegistry,
  piLoadSession,
  piRenameSession,
  piSend,
  piSendContent,
  piSetModel,
  sessionEntriesToChatMessages,
  sessionFileDecisions,
  type InitResult,
  type WorkspaceInfo,
} from "@ninide/ui-contract/pi-client";
import { invoke, isElectronBridgeUnavailable } from "@ninide/platform/electron-api";
import { friendlyError } from "@ninide/platform/error-format";
import { withTrace, generateTrace } from "@ninide/logging-renderer";
import { useSessionStore, type UserContentPart } from "@ninide/ui-state/session-store";
import { useFileReviewStore } from "@ninide/ui-state/file-review-store";
import { useSessionsStore } from "@/stores/sessionsStore";
import { useFeedbackStore } from "@ninide/ui-state/feedback-store";
import { usePendingExpertStore } from "@ninide/ui-state/pending-expert-store";
import { useProjectsStore, type ProjectMeta } from "@ninide/ui-state/projects-store";
import type { useOptimisticNewSession } from "@/hooks/useOptimisticNewSession";
import { composeDiscoverBody, newSessionFlow } from "@/lib/agent/newSessionFlow";
import { abandonInFlightStream } from "@/lib/agent/abandonStream";
import { reportEvent } from "@/lib/telemetry/telemetryContract";
import { clearRequestedMarketTab, requestMarketTab } from "@ninide/agent-rpc/navigation/market-tab";
import type { AgentEntry } from "@ninide/shared-types";
import type { UseAgentSessionReturn } from "@/hooks/useAgentSession";
import {
  ACTIVE_SESSION_STORAGE_KEY,
  STREAM_DEBUG,
  appLogger,
  deriveTitle,
  extractMarkdownBody,
  isPlaceholderTitle,
  lookupSessionTitle,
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
    [sessionStore, sessionsStore, setPlaceholderView],
  );

  const handleSelectKnowledgeFromSearch = useCallback(
    (entryId: string, url?: string) => {
      localStorage.setItem("ninide.knowledge.target", JSON.stringify({ entryId, url }));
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

  const handleSendNew = useCallback(
    async (text: string, content?: UserContentPart[]) => {
      if (STREAM_DEBUG) console.log("[NinIDE] handleSendNew:", { text, cwd: cwdRef.current, modelId: currentModelId });
      setPlaceholderView(null);
      const { pendingId, promise } = optimisticSession.ensureNewSession(
        cwdRef.current,
        autoModelMode ? undefined : currentModelId,
      );
      const optimisticContent = content ?? [{ type: "text" as const, text }];
      sessionStore.getState().pushOptimisticUserContent(optimisticContent);
      sessionStore.getState().setStreaming(true);
      sessionsStore.getState().upsert({ sessionId: pendingId, title: deriveTitle(text), cwd: cwdRef.current, status: "working" });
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
            awaitPendingNewSession: optimisticSession.awaitPendingNewSession,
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

  const handleSendCurrent = useCallback(
    async (text: string) => {
      const traceId = generateTrace();
      withTrace(appLogger, traceId).info("composer.send.current", { sessionId: currentSessionId, textLength: text.length });
      if (!currentSessionId) return handleSendNew(text);
      if (sessionStore.getState().streaming) return;
      try {
        sessionsStore.getState().upsert({ sessionId: currentSessionId, status: "working" });
        const t = lookupSessionTitle(currentSessionId);
        if (isPlaceholderTitle(t)) {
          const derivedTitle = deriveTitle(text);
          sessionsStore.getState().upsert({ sessionId: currentSessionId, title: derivedTitle });
          void piRenameSession(currentSessionId, derivedTitle, cwdRef.current).catch(() => undefined);
        }
        sessionStore.getState().pushOptimisticUser(text);
        sessionStore.getState().setStreaming(true);
        if (cwdRef.current) {
          void invoke("checkpoint:create", {
            sessionId: currentSessionId,
            cwd: cwdRef.current,
            label: text.slice(0, 60),
          }).catch(() => undefined);
        }
        await piSend(currentSessionId, text, { traceId, autoMode: autoModelMode });
      } catch (e) {
        sessionStore.getState().setError(friendlyError(e));
        sessionStore.getState().setStreaming(false);
        sessionStore.getState().popOptimistic();
        sessionsStore.getState().upsert({ sessionId: currentSessionId, status: "failed" });
        if (isElectronBridgeUnavailable(e)) notifyBridgeUnavailable();
      }
    },
    [currentSessionId, handleSendNew, sessionStore, sessionsStore, notifyBridgeUnavailable, autoModelMode, cwdRef],
  );

  const handleSendContent = useCallback(
    async (content: UserContentPart[]) => {
      const traceId = generateTrace();
      const textPart = content.find((c) => c.type === "text");
      const textForLog = textPart?.text ?? "";
      withTrace(appLogger, traceId).info("composer.send.content", { sessionId: currentSessionId, textLength: textForLog.length });
      if (!currentSessionId) return handleSendNew(textForLog, content);
      if (sessionStore.getState().streaming) return;
      try {
        sessionsStore.getState().upsert({ sessionId: currentSessionId, status: "working" });
        const t = lookupSessionTitle(currentSessionId);
        if (isPlaceholderTitle(t) && textPart?.text) {
          const derivedTitle = deriveTitle(textPart.text);
          sessionsStore.getState().upsert({ sessionId: currentSessionId, title: derivedTitle });
          void piRenameSession(currentSessionId, derivedTitle, cwdRef.current).catch(() => undefined);
        }
        sessionStore.getState().pushOptimisticUserContent(content);
        sessionStore.getState().setStreaming(true);
        if (cwdRef.current) {
          void invoke("checkpoint:create", {
            sessionId: currentSessionId,
            cwd: cwdRef.current,
            label: (textForLog || "Attachment turn").slice(0, 60),
          }).catch(() => undefined);
        }
        await piSendContent(currentSessionId, content, { traceId, mode: "queue", autoMode: autoModelMode });
      } catch (e) {
        sessionStore.getState().setError(friendlyError(e));
        sessionStore.getState().setStreaming(false);
        sessionStore.getState().popOptimistic();
        sessionsStore.getState().upsert({ sessionId: currentSessionId, status: "failed" });
        if (isElectronBridgeUnavailable(e)) notifyBridgeUnavailable();
      }
    },
    [currentSessionId, handleSendNew, sessionStore, sessionsStore, notifyBridgeUnavailable, autoModelMode, cwdRef],
  );

  const handleCancel = useCallback(async () => {
    if (!currentSessionId) return;
    try {
      await piCancel(currentSessionId);
    } catch (e) {
      sessionStore.getState().setError(friendlyError(e));
      if (isElectronBridgeUnavailable(e)) notifyBridgeUnavailable();
    } finally {
      abandonInFlightStream({ sessionId: currentSessionId, reason: localize("session.userCancelled", "Cancelled by user"), status: "completed" });
    }
  }, [currentSessionId, sessionStore, notifyBridgeUnavailable]);

  const handleRenameTitle = useCallback(
    async (newTitle: string) => {
      if (!currentEntry) return;
      try {
        await piRenameSession(currentEntry.sessionId, newTitle, currentEntry.cwd);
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
      const trySet = () => piSetModel(currentSessionId, modelId);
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
            await piLoadSession(currentSessionId, currentEntry?.cwd ?? cwdRef.current);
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
        const trySet = () => piSetModel(currentSessionId, currentModelId);
        try {
          await trySet();
        } catch (error) {
          const message = String(error);
          if (/unknown session/i.test(message)) {
            try {
              await piLoadSession(currentSessionId, currentEntry?.cwd ?? cwdRef.current);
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
    (newCwd: string) => {
      cwdRef.current = newCwd;
      setSwitchingWorkspace(newCwd);
      setSelectedWorkspaceCwd(newCwd);
      void piCreateWorkspace(newCwd)
        .then(async (created) => {
          const selectedCwd = created?.workspace?.cwd ?? created?.workspace?.path ?? newCwd;
          cwdRef.current = selectedCwd;
          setSelectedWorkspaceCwd(selectedCwd);
          setInit((previous) => (previous ? { ...previous, cwd: selectedCwd } : previous));
          sessionsStore.getState().setHomeCwd(selectedCwd);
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
            piListWorkspaceRegistry(),
            piListSessions(selectedCwd).catch(() => null),
          ]);
          sessionsStore.getState().setWorkspaces(registry.items);
          setWorkspaces(registry.items);
          if (wsSessions) {
            sessionsStore.getState().setWorkspaceSessions(selectedCwd, wsSessions);
          }
        })
        .catch((error) => {
          setToast(localize("workspace.unavailable", "Workspace unavailable: {0}", String(error).replace(/^Error:\s*/u, "")), { kind: "warning" });
        })
        .finally(() => {
          setSwitchingWorkspace((current) => (current === newCwd ? null : current));
        });
    },
    [cwdRef, sessionsStore, setInit, setSelectedWorkspaceCwd, setSwitchingWorkspace, setToast, setTrustRequest, setWorkspaces],
  );

  const handleNewSession = useCallback(() => {
    localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
    setPlaceholderView(null);
    sessionsStore.getState().setCurrent(null);
  }, [sessionsStore, setPlaceholderView]);

  const handleGoHome = useCallback(() => {
    localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
    setPlaceholderView(null);
    sessionsStore.getState().setCurrent(null);
  }, [sessionsStore, setPlaceholderView]);

  const handleCloseWorkspace = useCallback(() => {
    const neutralCwd = init?.cwd ?? "";
    cwdRef.current = neutralCwd;
    setSelectedWorkspaceCwd(null);
    sessionsStore.getState().setHomeCwd(neutralCwd);
    sessionsStore.getState().setCurrent(null);
    localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
    setPlaceholderView(null);
  }, [cwdRef, init?.cwd, sessionsStore, setPlaceholderView, setSelectedWorkspaceCwd]);

  const handleSelectSession = useCallback(
    async (sessionId: string, sessionCwd?: string) => {
      setPlaceholderView(null);
      sessionsStore.getState().setCurrent(sessionId);
      const isLiveRunning = sessionStore.getState().runningSessionIds.has(sessionId);
      sessionStore.getState().setSession(sessionId);
      if (isLiveRunning && sessionStore.getState().messages.length > 0) {
        void piLoadSession(sessionId, sessionCwd ?? "").catch(() => undefined);
        return;
      }
      sessionStore.getState().setHistoryLoading(sessionId, true);
      try {
        const decisionsPromise = useFileReviewStore.getState().hydratedSessions[sessionId]
          ? Promise.resolve()
          : sessionFileDecisions(sessionId, sessionCwd)
              .then((res) => useFileReviewStore.getState().hydrateSession(sessionId, res.decisions))
              .catch(() => useFileReviewStore.getState().hydrateSession(sessionId, []));
        await piLoadSession(sessionId, sessionCwd ?? "");
        const [entries] = await Promise.all([agentSessionMessages(sessionId), decisionsPromise]);
        const { messages: history } = sessionEntriesToChatMessages(entries);
        useSessionStore.getState().loadHistoryMessages(sessionId, history as unknown as import("@ninide/ui-state/session-store").ChatMessage[]);
      } catch (e) {
        if (sessionStore.getState().sessionId === sessionId) {
          sessionStore.getState().setError(friendlyError(e));
        }
      } finally {
        sessionStore.getState().setHistoryLoading(sessionId, false);
      }
    },
    [sessionStore, sessionsStore, setPlaceholderView],
  );

  const handleRewound = useCallback(async () => {
    const id = sessionStore.getState().sessionId;
    if (!id) return;
    sessionStore.getState().setHistoryLoading(id, true);
    try {
      await piLoadSession(id, cwdRef.current);
      const entries = await agentSessionMessages(id);
      const { messages: history } = sessionEntriesToChatMessages(entries);
      useSessionStore.getState().loadHistoryMessages(id, history as unknown as import("@ninide/ui-state/session-store").ChatMessage[]);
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
      if (oldId && oldId !== newId) useFeedbackStore.getState().renameSession(oldId, newId);
      void piLoadSession(newId, cwd).catch((e) => sessionStore.getState().setError(friendlyError(e)));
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
      sessionsStore.getState().upsert({ sessionId: pendingId, title: agent ? agent.name : deriveTitle(prompt), cwd, status: "working" });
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
      const title = message ? deriveTitle(message) : localize("project.chatTitle", "{0} Chat", project.name);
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
      console.error("[NinIDE] Agent thread died:", reason);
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

  return {
    handleNavigate,
    handleSelectKnowledgeFromSearch,
    handleOpenProjectFromSidebar,
    handleSendNew,
    handleSendCurrent,
    handleSendContent,
    handleCancel,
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
