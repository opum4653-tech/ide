/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { shallow } from "zustand/shallow";
import { useSessionStore, type ChatMessage } from "@app/state/sessionStore";
import { useSessionsStore } from "@/stores/sessionsStore";
import { useMessageQueueStore } from "@/stores/messageQueueStore";
import {
  ninsorAgentListSessions,
  sessionFork,
  tasksListForSession,
} from "@app/contract/ninsorAgentClient";
import { confirm } from "@app/platform/electronApi";
import type { SessionTask } from "@app/sharedTypes";
import { getRendererPluginRuntime } from "@/lib/runtime/rendererPluginRuntime";
import type { DeepSeekSessionListSnapshot } from "@app/rendererHost";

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

export function useChatViewSession({
  propSessionId,
  cwd,
  onSelectWorkspace,
  onForked,
  onToast,
}: {
  propSessionId?: string | null;
  cwd?: string;
  onSelectWorkspace?: (cwd: string) => void;
  onForked?: (newSessionId: string) => void;
  onToast?: (msg: string) => void;
}) {
  const storeSessionId = useSessionStore((s) => s.sessionId);
  const sessionId = propSessionId !== undefined ? propSessionId : storeSessionId;
  const isForeground = sessionId === storeSessionId;

  const messages = useSessionStore(
    (s) =>
      isForeground
        ? s.messages
        : sessionId
          ? s.sessionSlices[sessionId]?.messages ?? []
          : [],
    messagesEqual,
  );
  const streaming = useSessionStore((s) =>
    isForeground
      ? s.streaming
      : sessionId
        ? s.sessionSlices[sessionId]?.streaming ?? false
        : false,
  );
  const streamingMessageId = useSessionStore((s) =>
    isForeground
      ? s.streamingMessageId
      : sessionId
        ? s.sessionSlices[sessionId]?.streamingMessageId ?? null
        : null,
  );
  const error = useSessionStore((s) =>
    isForeground
      ? s.error
      : sessionId
        ? s.sessionSlices[sessionId]?.error ?? null
        : null,
  );
  const historyLoading = useSessionStore((s) =>
    isForeground
      ? s.historyLoading
      : sessionId
        ? s.sessionSlices[sessionId]?.historyLoading ?? false
        : false,
  );
  const plan = useSessionStore((s) =>
    isForeground
      ? s.plan
      : sessionId
        ? s.sessionSlices[sessionId]?.plan ?? null
        : null,
  );
  const artifactVersion = useSessionStore((s) => s.artifactVersion);
  const taskVersion = useSessionStore((s) => s.taskVersion);

  const [ninsorAgentSubagentMode, setNinsorSubagentMode] = useState<"one-shot" | "continuable" | undefined>();
  const rendererRuntime = getRendererPluginRuntime();
  const subscribeRendererSessions = useCallback(
    (listener: () => void) => {
      const service = rendererRuntime.context.get("sessions") as {
        list?: { subscribe?: (callback: () => void) => () => void };
      } | undefined;
      return service?.list?.subscribe?.(listener) ?? (() => undefined);
    },
    [rendererRuntime],
  );
  const getRendererSessionSnapshot = useCallback(() => {
    const service = rendererRuntime.context.get("sessions") as {
      list?: { getSnapshot?: () => DeepSeekSessionListSnapshot };
    } | undefined;
    return service?.list?.getSnapshot?.() ?? EMPTY_RENDERER_SESSION_SNAPSHOT;
  }, [rendererRuntime]);
  const getServerRendererSessionSnapshot = useCallback(() => EMPTY_RENDERER_SESSION_SNAPSHOT, []);
  const rendererSessionSnapshot = useSyncExternalStore(
    subscribeRendererSessions,
    getRendererSessionSnapshot,
    getServerRendererSessionSnapshot,
  );
  const sessionRecord = sessionId ? rendererSessionSnapshot.byId[sessionId] : undefined;

  useEffect(() => {
    setNinsorSubagentMode(undefined);
    if (!sessionId || sessionId.startsWith("__pending_")) return;
    let disposed = false;
    const effectiveCwd = (cwd ?? "").trim();
    if (!effectiveCwd) return;
    void ninsorAgentListSessions(effectiveCwd)
      .then((items) => {
        if (!disposed) setNinsorSubagentMode(items.find((item) => item.sessionId === sessionId)?.subagentMode);
      })
      .catch(() => {
        if (!disposed) setNinsorSubagentMode(undefined);
      });
    return () => {
      disposed = true;
    };
  }, [cwd, sessionId]);

  const oneShotCatalogEntry = sessionId
    ? Object.values(rendererSessionSnapshot.subagentsByParent).some((catalog) =>
        catalog.entries.some((entry) => entry.kind === "child" && entry.id === sessionId && entry.mode === "one-shot"),
      )
    : false;
  const readOnlySubagent =
    ninsorAgentSubagentMode === "one-shot" ||
    sessionRecord?.subagentMode === "one-shot" ||
    oneShotCatalogEntry ||
    (rendererSessionSnapshot.currentAddress?.childSessionId === sessionId &&
      rendererSessionSnapshot.currentAddress.mode === "one-shot");

  const setDraft = useSessionsStore((s) => s.setDraft);
  const draft = useSessionsStore((s) => (sessionId ? s.drafts[sessionId] ?? "" : ""));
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
  }, [sessionId, taskVersion]);

  const [switchingWorkspace, setSwitchingWorkspace] = useState<string | null>(null);
  const handleComposerWorkspaceChange = useCallback(
    (next: string) => {
      setSwitchingWorkspace(next);
      if (!onSelectWorkspace) return;
      Promise.resolve(onSelectWorkspace(next))
        .catch(() => undefined)
        .finally(() => setSwitchingWorkspace(null));
    },
    [onSelectWorkspace],
  );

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

  const handleComposerEnqueue = useCallback(
    (
      text: string,
      content?: Array<
        | { type: "text"; text: string }
        | { type: "image"; mediaType: string; data: string; name?: string }
        | { type: "file"; mediaType: string; data: string; name?: string }
      >,
    ) => {
      if (!sessionId) return;
      useMessageQueueStore.getState().enqueue(sessionId, text, content);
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

  return {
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
    sessionTasks,
    switchingWorkspace,
    handleComposerWorkspaceChange,
    handleForkRequest,
    handleComposerEnqueue,
    handleComposerDraftChange,
  };
}
