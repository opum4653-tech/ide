/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { localize } from "@app/nls";
import {
  ninsorAgentInit,
  agentSlotSnapshot,
  onAgentSlotEvent,
  ninsorAgentAuthStatus,
  ninsorAgentListSessions,
  ninsorAgentListWorkspaceRegistry,
  providersList,
  flattenModels,
  agentOnNinsorTelemetryEvent,
  agentRuntimeConfigGet,
  type InitResult,
  type WorkspaceInfo,
} from "@app/contract/ninsorAgentClient";
import { applySlotNormalizedEvent } from "@/hooks/slotEventBridge";
import { useSessionStore } from "@app/state/sessionStore";
import { useLiveStatusStore } from "@app/state/liveStatusStore";
import { useSessionsStore } from "@/stores/sessionsStore";
import { setToast as pushToast, useToastStore } from "@app/state/toastStore";
import { useTheme } from "@app/theme/client";
import { useAgentSession } from "@/hooks/useAgentSession";
import { useOptimisticNewSession } from "@/hooks/useOptimisticNewSession";
import { getElectronBridgeStatus } from "@app/platform/electronApi";
import { casdoorLogout, casdoorStatus, type CasdoorSessionView } from "@/lib/casdoor/casdoorClient";
import { auditRecord } from "@/lib/audit/auditClient";
import { getRendererPluginRuntime } from "@/lib/runtime/rendererPluginRuntime";
import {
  registerTelemetryProvider,
  createConsoleTelemetryProvider,
  reportEvent,
  type TelemetryProvider,
} from "@/lib/telemetry/telemetryContract";
import { exportEventsBatch, type OtlpConfig } from "@/lib/telemetry/otlpExporter";
import type { ModelOption } from "@app/workbench";
import type { AppShellRuntime, ExtensionUiBySession, SettingsSection, ToastOptions } from "./types";
import {
  createNavigationHistory,
  moveNavigationHistory,
  pushNavigationLocation,
  sameNavigationLocation,
  type NavigationLocation,
} from "../layout/navigationHistory";
import { ACTIVE_SESSION_STORAGE_KEY, appLogger } from "./shellHelpers";
import { initializeSettingsPreferences } from "@app/settings";
import { useShellListeners } from "./useShellListeners";
import { useShellSessionActions } from "./useShellSessionActions";

export { EXPERT_PERSONA_BEGIN, EXPERT_PERSONA_END } from "./shellHelpers";

export function useAppShellRuntime(): AppShellRuntime {
  const [init, setInit] = useState<InitResult | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("general");
  const [casdoorSession, setCasdoorSession] = useState<CasdoorSessionView | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  const [dataDirOpen, setDataDirOpen] = useState(false);
  const [trustRequest, setTrustRequest] = useState<{ cwd?: string; reason?: string } | null>(null);
  const [taskRefreshSignal, setTaskRefreshSignal] = useState(0);
  const [placeholderView, setPlaceholderView] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const toastQueue = useToastStore((s) => s.queue);
  const dismissToast = useToastStore((s) => s.dismiss);
  const [autoModelMode, setAutoModelMode] = useState(false);
  const [currentModelId, setCurrentModelId] = useState<string | undefined>(undefined);
  const [models, setModels] = useState<ModelOption[]>([]);
  const [workspaces, setWorkspaces] = useState<WorkspaceInfo[]>([]);
  const [selectedWorkspaceCwd, setSelectedWorkspaceCwd] = useState<string | null>(null);
  const [switchingWorkspace, setSwitchingWorkspace] = useState<string | null>(null);
  const [extensionText, setExtensionText] = useState("");
  const [extensionTextNonce, setExtensionTextNonce] = useState(0);
  const [extensionTextBySession, setExtensionTextBySession] = useState<Record<string, string>>({});
  const [extensionUiBySession, setExtensionUiBySession] = useState<Record<string, ExtensionUiBySession>>({});

  const cwdRef = useRef<string>("");
  const currentModelIdRef = useRef<string | undefined>(undefined);
  const extensionTextBySessionRef = useRef<Record<string, string>>({});
  const handleAgentDiedRef = useRef<(payload: { reason: string }) => void>(() => {});
  const refreshModelsRef = useRef<() => Promise<void>>(() => Promise.resolve());

  const rendererRuntime = getRendererPluginRuntime();
  const { setTheme } = useTheme();
  const optimisticSession = useOptimisticNewSession();
  const sessionStore = useSessionStore;
  const sessionsStore = useSessionsStore;
  const currentSessionId = sessionsStore((s) => s.currentSessionId) ?? undefined;
  const initialNavigationLocation: NavigationLocation = {
    placeholderView,
    sessionId: currentSessionId ?? null,
    settingsSection,
  };
  const [navigationHistory, setNavigationHistory] = useState(
    () => createNavigationHistory(initialNavigationLocation),
  );
  const navigationHistoryRef = useRef(navigationHistory);
  const lastNavigationLocationRef = useRef(initialNavigationLocation);
  const pendingNavigationLocationRef = useRef<NavigationLocation | null>(null);

  useEffect(() => {
    const location: NavigationLocation = {
      placeholderView,
      sessionId: currentSessionId ?? null,
      settingsSection,
    };
    const pending = pendingNavigationLocationRef.current;
    if (pending) {
      if (sameNavigationLocation(location, pending)) {
        lastNavigationLocationRef.current = location;
        pendingNavigationLocationRef.current = null;
      }
      return;
    }
    if (sameNavigationLocation(lastNavigationLocationRef.current, location)) return;
    lastNavigationLocationRef.current = location;
    const next = pushNavigationLocation(navigationHistoryRef.current, location);
    if (next !== navigationHistoryRef.current) {
      navigationHistoryRef.current = next;
      setNavigationHistory(next);
    }
  }, [currentSessionId, placeholderView, settingsSection]);

  const setToast = useCallback((message: string, opts?: ToastOptions) => {
    return pushToast(message, { kind: opts?.kind, ttlMs: opts?.ttlMs, id: opts?.id, action: opts?.action });
  }, []);

  useEffect(() => { extensionTextBySessionRef.current = extensionTextBySession; }, [extensionTextBySession]);
  useEffect(() => { currentModelIdRef.current = currentModelId; }, [currentModelId]);

  const notifyBridgeUnavailable = useCallback(() => {
    setToast(localize("bridge.unavailable", "Electron bridge is unavailable. Please restart or rebuild the app."));
  }, [setToast]);

  const refreshModels = useCallback(async () => {
    try {
      const [list, auth] = await Promise.all([providersList(), ninsorAgentAuthStatus()]);
      const options = flattenModels(list);
      setModels(options);
      setCurrentModelId((prev) => (prev && options.some((o) => o.id === prev) ? prev : options[0]?.id));
      setInit((prev) => (prev ? { ...prev, auth } : prev));
    } catch {}
  }, []);
  refreshModelsRef.current = refreshModels;

  const sessionEvents = useAgentSession({
    setTrustRequest,
    setTaskRefreshSignal,
    setExtensionTextBySession,
    setExtensionText,
    setExtensionTextNonce,
    setExtensionUiBySession,
    setWorkspaces,
    setTheme,
    setToast,
    extensionTextBySessionRef,
    refreshModels: () => refreshModelsRef.current(),
    notifyBridgeUnavailable,
    handleAgentDied: (payload) => handleAgentDiedRef.current?.(payload) ?? undefined,
    cwdRef,
    currentModelIdRef,
  });

  useShellListeners({
    sessionStore,
    sessionsStore,
    rendererRuntime,
    cwdRef,
    refreshModelsRef,
    sidebarCollapsed,
    setToast,
    notifyBridgeUnavailable,
    setCasdoorSession,
    setWorkspaces,
    setSidebarCollapsed,
    setTheme,
    setSearchOpen,
    setSettingsSection,
    setSettingsOpen,
    setPlaceholderView,
  });

  useEffect(() => {
    initializeSettingsPreferences();
    void agentRuntimeConfigGet();
    registerTelemetryProvider(createConsoleTelemetryProvider({ sink: (e) => console.debug(`[telemetry] ${e.level.toUpperCase()} ${e.name}`, e.props ?? "") }));
    const otlpEndpoint = typeof localStorage !== "undefined" ? localStorage.getItem("app.otlp.endpoint") : null;
    if (otlpEndpoint) {
      const otlpConfig: OtlpConfig = { endpoint: otlpEndpoint, serviceName: "app" };
      const otlpProvider: TelemetryProvider = {
        id: "otlp",
        isEnabled: () => true,
        reportEvent: (e) => { void exportEventsBatch([e], otlpConfig, { post: async () => ({ ok: true, status: 200 }) }); },
        reportMetric: () => {},
      };
      registerTelemetryProvider(otlpProvider);
    }
    reportEvent("app_started", "info");
    void agentOnNinsorTelemetryEvent((event) => {
      if (!event || typeof event.name !== "string") return;
      reportEvent(event.name, event.level ?? "info", event.props, { ts: event.ts });
    }).catch(() => {});
    void import("@/lib/security/sandboxInit")
      .then((m) => m.tryActivateSandbox())
      .then((status) => { if (status.activated) console.log(`[App] OS-level sandbox activated`); })
      .catch(() => {});
    sessionsStore.getState().setLoading(true);
    let cancelled = false;
    let unlistenSlot: (() => void) | undefined;
    let activeSlotProviderId: string | null = "builtin";
    let initInFlight = false;
    let initCompleted = false;

    const loadAgentRuntimeState = async () => {
      if (initInFlight) return;
      initInFlight = true;
      try {
        const [result, slotSnap] = await Promise.all([
          ninsorAgentInit(),
          agentSlotSnapshot().catch(() => null),
        ]);
        if (cancelled) return;
        activeSlotProviderId = result.noAgentActive
          ? null
          : (slotSnap?.activeProviderId ?? "builtin");
        initCompleted = true;
        cwdRef.current = result.cwd;
        sessionsStore.getState().setHomeCwd(result.cwd);
        setInit(result);
        setCurrentModelId(result.defaultModelId);

        if (result.noAgentActive) {
          sessionsStore.getState().setIndependent([]);
          sessionsStore.getState().setWorkspaces([]);
          sessionsStore.getState().setCurrent(null);
          sessionsStore.getState().setLoading(false);
          setWorkspaces([]);
          setModels([]);
          return;
        }

        const [independent, registry] = await Promise.all([
          ninsorAgentListSessions(result.cwd).catch(() => []),
          ninsorAgentListWorkspaceRegistry().catch(() => ({ items: [], archivedSessionIds: [] })),
        ]);
        if (cancelled) return;
        const ws = registry.items;
        sessionsStore.getState().setIndependent(independent);
        sessionsStore.getState().setWorkspaces(ws);
        await Promise.all(
          ws
            .filter((w) => w.cwd && w.cwd !== result.cwd)
            .map(async (w) => {
              const list = await ninsorAgentListSessions(w.cwd).catch(() => null);
              if (list && !cancelled) sessionsStore.getState().setWorkspaceSessions(w.cwd, list);
            }),
        );
        if (cancelled) return;
        sessionsStore.getState().setCurrent(null);
        sessionsStore.getState().setLoading(false);
        setWorkspaces(ws);
        try { localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY); } catch {}
        const providers = await providersList();
        const providerOptions = flattenModels(providers);
        if (!cancelled) setModels(providerOptions);
        const refreshedAuth = await ninsorAgentAuthStatus();
        if (!cancelled) {
          setInit((previous) => (previous ? { ...previous, auth: refreshedAuth } : previous));
        }
        if (!cancelled && providerOptions.length > 0) {
          const ninsorAgentDefault = result.defaultModelId;
          setCurrentModelId((previous) =>
            previous && providerOptions.some((model) => model.id === previous)
              ? previous
              : providerOptions.find((model) => model.id === ninsorAgentDefault)?.id ?? providerOptions[0]?.id,
          );
        }
      } catch (e) {
        if (cancelled) return;
        sessionsStore.getState().setLoading(false);
        const bridge = getElectronBridgeStatus();
        const raw = String(e);
        if (!bridge.available) {
          notifyBridgeUnavailable();
          appLogger.warn("bridge.init.failed", { reason: bridge.reason ?? "unknown" });
        }
        setInitError(bridge.available ? raw : `Electron bridge unavailable (${bridge.reason})`);
      } finally {
        initInFlight = false;
      }
    };

    void loadAgentRuntimeState();
    void onAgentSlotEvent((ev) => {
      if (ev.type === "slotChanged") {
        const nextProviderId = ev.snapshot.activeProviderId;
        if (nextProviderId === activeSlotProviderId && (initInFlight || initCompleted)) {
          return;
        }
        activeSlotProviderId = nextProviderId;
        if (!activeSlotProviderId) {
          sessionStore.getState().setStreaming(false);
        }
        void loadAgentRuntimeState();
        return;
      }
      applySlotNormalizedEvent(ev, activeSlotProviderId);
    }).then((unlisten) => {
      if (cancelled) unlisten();
      else unlistenSlot = unlisten;
    }).catch(() => undefined);

    return () => {
      cancelled = true;
      unlistenSlot?.();
    };
  }, [sessionStore, sessionsStore, notifyBridgeUnavailable]);

  const currentEntry = sessionsStore((s) => {
    const id = s.currentSessionId;
    if (!id) return undefined;
    const inTasks = s.independent.find((x) => x.sessionId === id);
    if (inTasks) return inTasks;
    for (const cwd of Object.keys(s.workspaceSessions)) {
      const hit = s.workspaceSessions[cwd].find((x) => x.sessionId === id);
      if (hit) return hit;
    }
    return undefined;
  });
  const currentTitle = currentEntry?.title || "";
  const streaming = sessionStore((s) => s.streaming);

  useEffect(() => {
    setExtensionText(extensionTextBySession[currentSessionId ?? ""] ?? "");
  }, [currentSessionId, extensionTextBySession]);

  const initCwd = init?.cwd ?? "";
  const sessionsVersion = useLiveStatusStore((s) => s.sessionsVersion);
  useEffect(() => {
    if (!initCwd) return;
    let cancelled = false;
    const handle = setTimeout(() => {
      if (cancelled) return;
      void (async () => {
        try {
          const [list, registry] = await Promise.all([ninsorAgentListSessions(initCwd), ninsorAgentListWorkspaceRegistry()]);
          if (cancelled) return;
          sessionsStore.getState().setIndependent(list);
          sessionsStore.getState().setWorkspaces(registry.items);
          setWorkspaces(registry.items);
          await Promise.all(
            registry.items
              .filter((w) => w.cwd && w.cwd !== initCwd)
              .map(async (w) => {
                const wsSessions = await ninsorAgentListSessions(w.cwd).catch(() => null);
                if (!cancelled && wsSessions) sessionsStore.getState().setWorkspaceSessions(w.cwd, wsSessions);
              }),
          );
        } catch (e) {
          appLogger.warn("sidebar.refresh.failed", { err: String(e) });
        }
      })();
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [initCwd, currentSessionId, sessionsStore, sessionsVersion]);

  const openSettings = useCallback((section?: SettingsSection) => {
    setSettingsSection(section ?? "general");
    setSettingsOpen(false);
    setPlaceholderView("Settings");
    void auditRecord({ event: "settings.open", outcome: "info", subject: section ?? "general" }).catch(() => undefined);
  }, []);

  const openAccountSettings = useCallback(() => {
    void import("@/lib/casdoor/casdoorClient")
      .then(({ casdoorOpenManagement }) => casdoorOpenManagement())
      .catch(() => undefined);
  }, []);

  const openSignIn = useCallback(() => { setSignInOpen(true); }, []);

  const handleLogin = useCallback(() => {
    setSignInOpen(true);
    void auditRecord({ event: "casdoor.login", outcome: "info", subject: "sign-in-dialog" }).catch(() => undefined);
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await casdoorLogout();
      setCasdoorSession(null);
      setToast(localize("casdoor.loggedOut", "Signed out of enterprise account"));
      void auditRecord({ event: "casdoor.logout", outcome: "success" }).catch(() => undefined);
    } catch (error) {
      setToast(localize("casdoor.logoutFailed", "Sign out failed: {0}", String(error).replace(/^Error:\s*/, "")));
      void auditRecord({ event: "casdoor.logout", outcome: "failure", detail: { error: String(error) } }).catch(() => undefined);
    }
  }, [setToast]);

  const showToast = useCallback((message: string) => { setToast(message, { ttlMs: 2000 }); }, [setToast]);

  const handlePlaceholder = useCallback(
    (label: string) => {
      if (label === "Notifications" || label === "\u901a\u77e5") {
        openSettings("notifications");
        return;
      }
      showToast(localize("workbench.unavailable", "{0} is currently unavailable", label));
    },
    [openSettings, showToast],
  );

  const actions = useShellSessionActions({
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
  });
  handleAgentDiedRef.current = actions.handleAgentDied;

  const restoreNavigationLocation = useCallback(
    (offset: -1 | 1) => {
      const result = moveNavigationHistory(navigationHistoryRef.current, offset);
      if (!result.location) return;
      navigationHistoryRef.current = result.history;
      setNavigationHistory(result.history);
      pendingNavigationLocationRef.current = result.location;
      const target = result.location;
      if (target.sessionId) {
        const state = sessionsStore.getState();
        const session =
          state.independent.find((entry) => entry.sessionId === target.sessionId) ??
          Object.values(state.workspaceSessions).flat().find((entry) => entry.sessionId === target.sessionId);
        if (target.placeholderView === "Settings") setSettingsSection(target.settingsSection);
        void actions.handleSelectSession(target.sessionId, session?.cwd);
        if (target.placeholderView) setPlaceholderView(target.placeholderView);
        return;
      }
      if (target.placeholderView) {
        if (target.placeholderView === "Settings") setSettingsSection(target.settingsSection);
        actions.handleNavigate(target.placeholderView);
        return;
      }
      actions.handleGoHome();
    },
    [actions, sessionsStore],
  );
  const navigateBack = useCallback(() => restoreNavigationLocation(-1), [restoreNavigationLocation]);
  const navigateForward = useCallback(() => restoreNavigationLocation(1), [restoreNavigationLocation]);

  return {
    init,
    initError,
    apiReady: init?.auth.ready ?? false,
    toastQueue,
    dismissToast,
    settingsOpen,
    settingsSection,
    searchOpen,
    trustRequest,
    placeholderView,
    canNavigateBack: navigationHistory.index > 0,
    canNavigateForward: navigationHistory.index < navigationHistory.entries.length - 1,
    setSettingsOpen,
    setSearchOpen,
    setTrustRequest,
    setPlaceholderView,
    setSettingsSection,
    feedbackOpen,
    setFeedbackOpen,
    signInOpen,
    setSignInOpen,
    openSignIn,
    setCasdoorSession,
    dataDirOpen,
    setDataDirOpen,
    sidebarCollapsed,
    setSidebarCollapsed,
    currentModelId,
    setCurrentModelId,
    autoModelMode,
    models,
    workspaces,
    selectedWorkspaceCwd,
    switchingWorkspace,
    currentSessionId,
    currentTitle,
    streaming,
    casdoorSession,
    taskRefreshSignal,
    extensionText,
    extensionTextNonce,
    extensionUiBySession,
    notifyBridgeUnavailable,
    openSettings,
    openAccountSettings,
    handleLogin,
    handleLogout,
    showToast,
    setToast,
    handlePlaceholder,
    navigateBack,
    navigateForward,
    handleNavigate: actions.handleNavigate,
    handleGoHome: actions.handleGoHome,
    handleNewSession: actions.handleNewSession,
    handleOpenProjectFromSidebar: actions.handleOpenProjectFromSidebar,
    handleSendNew: actions.handleSendNew,
    handleSendNewForPane: actions.handleSendNewForPane,
    handleSendCurrent: actions.handleSendCurrent,
    handleSendForSession: actions.handleSendForSession,
    handleSendContent: actions.handleSendContent,
    handleSendContentForSession: actions.handleSendContentForSession,
    handleCancel: actions.handleCancel,
    handleCancelForSession: actions.handleCancelForSession,
    handleSelectSession: actions.handleSelectSession,
    handleRenameTitle: actions.handleRenameTitle,
    handleModelChange: actions.handleModelChange,
    handleAutoModelModeChange: actions.handleAutoModelModeChange,
    handleSelectWorkspace: actions.handleSelectWorkspace,
    handleCloseWorkspace: actions.handleCloseWorkspace,
    handleRewound: actions.handleRewound,
    handleForked: actions.handleForked,
    handleStartWithExpert: actions.handleStartWithExpert,
    handleLaunchDiscover: actions.handleLaunchDiscover,
    handleStartProject: actions.handleStartProject,
    handleStartProjectConversation: actions.handleStartProjectConversation,
    handleSelectKnowledgeFromSearch: actions.handleSelectKnowledgeFromSearch,
    refreshModels,
    sessionEvents,
  };
}
