/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { localize } from "@ninide/nls";
import {
  piInit,
  piAuthStatus,
  piSend,
  piSendContent,
  piCancel,
  piLoadSession,
  piListSessions,
  piListWorkspaces,
  piListWorkspaceRegistry,
  piRenameSession,
  piSetModel,
  piCreateWorkspace,
  folderTrustIsTrusted,
  providersList,
  flattenModels,
  agentOnPiTelemetryEvent,
  agentSessionMessages,
  sessionEntriesToChatMessages,
  sessionFileDecisions,
  type InitResult,
  type WorkspaceInfo,
} from "@ninide/ui-contract/pi-client";
import { useSessionStore, type UserContentPart } from "@ninide/ui-state/session-store";
import { useFileReviewStore } from "@ninide/ui-state/file-review-store";
import { useSessionsStore } from "@/stores/sessionsStore";
import { useFeedbackStore } from "@ninide/ui-state/feedback-store";
import { usePendingExpertStore } from "@ninide/ui-state/pending-expert-store";
import { setToast as pushToast, useToastStore } from "@ninide/ui-state/toast-store";
import { useProjectsStore, type ProjectMeta } from "@ninide/ui-state/projects-store";
import { getStoredThemeName, useTheme } from "@ninide/ui-theme/client";
import { clearRequestedMarketTab, requestMarketTab } from "@ninide/agent-rpc/navigation/market-tab";
import { useAgentSession } from "@/hooks/useAgentSession";
import { useOptimisticNewSession } from "@/hooks/useOptimisticNewSession";
import { newSessionFlow, composeDiscoverBody } from "@/lib/agent/newSessionFlow";
import { abandonInFlightStream } from "@/lib/agent/abandonStream";
import {
  invoke,
  listenSafe,
  isElectronBridgeUnavailable,
  getElectronBridgeStatus,
  installRendererDiagnosticWatchdogs,
  fetchDiagnosticsReportText,
  type DiagnosticsIncidentItem,
} from "@ninide/platform/electron-api";
import { friendlyError } from "@ninide/platform/error-format";

import { casdoorLogout, casdoorStatus, type CasdoorSessionView } from "@/lib/casdoor/casdoorClient";
import { auditRecord } from "@/lib/audit/auditClient";
import type { CasdoorLifecycleEvent } from "@ninide/auth-casdoor";
import { getRendererPluginRuntime } from "@/lib/runtime/rendererPluginRuntime";
import { createRendererLogger, generateTrace, withTrace } from "@ninide/logging-renderer";
import {
  registerTelemetryProvider,
  createConsoleTelemetryProvider,
  reportEvent,
  type TelemetryProvider,
} from "@/lib/telemetry/telemetryContract";
import { exportEventsBatch, type OtlpConfig } from "@/lib/telemetry/otlpExporter";
import type { ModelOption } from "@ninide/ui-workbench";
import type { AgentEntry } from "@ninide/shared-types";
import type { AppShellRuntime, ExtensionUiBySession, SettingsSection, ToastOptions } from "./types";
import {
  createNavigationHistory,
  moveNavigationHistory,
  pushNavigationLocation,
  sameNavigationLocation,
  type NavigationLocation,
} from "./navigationHistory";

export { EXPERT_PERSONA_BEGIN, EXPERT_PERSONA_END } from "@/lib/agent/personaMarkers";

const ACTIVE_SESSION_STORAGE_KEY = "ninide.active-session";
type PersistedActiveSession = { sessionId: string; cwd: string };

function readPersistedActiveSession(): PersistedActiveSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && typeof parsed.sessionId === "string" && typeof parsed.cwd === "string") {
      return parsed as PersistedActiveSession;
    }
  } catch {   }
  return null;
}

function deriveTitle(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return "New Chat";

  const stripped = trimmed
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#*`>~_]{1,3}/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const source = stripped || trimmed;
  if (source.length <= 20) return source;
  const head = source.slice(0, 20);
  const boundary = Math.max(head.lastIndexOf(" "), head.lastIndexOf(","), head.lastIndexOf("\uff0c"), head.lastIndexOf("\u3002"), head.lastIndexOf(";"), head.lastIndexOf("\uff1b"));
  return `${boundary >= 10 ? head.slice(0, boundary) : head}…`;
}

function isStreamDebugEnabled(): boolean {
  return typeof window !== "undefined" && (window.localStorage?.getItem("ninide.stream.debug") === "1");
}
const STREAM_DEBUG = isStreamDebugEnabled();

const appLogger = createRendererLogger({ devMode: false, name: "ninide-app" });

function isPlaceholderTitle(title?: string | null): boolean {
  if (!title) return true;
  return /^(New Chat|Forked Chat|Untitled Chat|NinIDE|Pi \u4f1a\u8bdd|\u65b0\u4f1a\u8bdd|\u5206\u53c9\u4f1a\u8bdd|\u672a\u547d\u540d\u4f1a\u8bdd)$/i.test(title);
}

function extractMarkdownBody(raw: string): string {
  const idx = raw.indexOf("\n\n");
  return idx === -1 ? raw : raw.slice(idx + 2);
}

export function useAppShellRuntime(): AppShellRuntime {
   
  const [init, setInit] = useState<InitResult | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("model");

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

  useEffect(() => {
    if (toastQueue.length === 0) return;
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    const now = Date.now();
    for (const entry of toastQueue) {
      if (entry.ttlMs <= 0) continue;
      const elapsed = now - entry.createdAt;
      const remaining = entry.ttlMs - elapsed;
      if (remaining <= 0) { dismissToast(entry.id); continue; }
      timers.push(setTimeout(() => dismissToast(entry.id), remaining));
    }
    return () => { for (const t of timers) clearTimeout(t); };
  }, [toastQueue, dismissToast]);

  useEffect(() => { extensionTextBySessionRef.current = extensionTextBySession; }, [extensionTextBySession]);
  useEffect(() => { currentModelIdRef.current = currentModelId; }, [currentModelId]);

  useEffect(() => {
    const stopWatchdog = installRendererDiagnosticWatchdogs(() => sessionStore.getState().sessionId);
    let disposed = false;
    let unlistenIncident: (() => void) | undefined;
    void listenSafe<DiagnosticsIncidentItem>("diagnostics://incident", (event) => {
      if (disposed || !event.payload) return;
      const inc = event.payload;
      setToast(
        localize("diagnostics.incidentSaved", "Diagnostic report saved ({0}). Click Copy Report or Open Logs to inspect.", inc.kind),
        {
          kind: "warning",
          ttlMs: 8000,
          id: `diag:${inc.kind}`,
          action: {
            label: localize("diagnostics.copyReport", "Copy Report"),
            onClick: () => {
              void fetchDiagnosticsReportText(150).then((text) => {
                if (text && navigator.clipboard?.writeText) {
                  void navigator.clipboard.writeText(text);
                }
              }).catch(() => undefined);
            },
          },
        },
      );
    }).then((cleanup) => {
      if (disposed) cleanup?.();
      else unlistenIncident = cleanup ?? undefined;
    }).catch(() => undefined);
    return () => {
      disposed = true;
      unlistenIncident?.();
      stopWatchdog();
    };
  }, [sessionStore, setToast]);

  const notifyBridgeUnavailable = useCallback(() => {
    setToast(localize("bridge.unavailable", "Electron bridge is unavailable. Please restart or rebuild the app."));
  }, [setToast]);

  const refreshModels = useCallback(async () => {
    try {
      const [list, auth] = await Promise.all([providersList(), piAuthStatus()]);
      const options = flattenModels(list);
      setModels(options);
      setCurrentModelId((prev) => prev && options.some((o) => o.id === prev) ? prev : options[0]?.id);
      setInit((prev) => (prev ? { ...prev, auth } : prev));
    } catch {   }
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

  useEffect(() => {
    let lastBridgeToastKey: string | null = null;
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      const status = getElectronBridgeStatus();
      if (!status.available) {
        const reason = status.reason ?? "unknown";
        if (lastBridgeToastKey !== reason) {
          lastBridgeToastKey = reason;
          const baseMessage = reason === "preload-not-loaded"
            ? localize("bridge.unavailable", "Electron bridge is unavailable. Please restart or rebuild the app.")
            : localize("bridge.unsupportedVersion", "Unsupported bridge version (apiVersion={0}). Please restart or rebuild the app.", status.apiVersion ?? "?");
          setToast(baseMessage, {
            kind: "warning", ttlMs: 0, id: "p:bridge-unavailable",
            action: {
              label: localize("common.retry", "Retry"), hint: "↵",
              onClick: () => {
                const s = getElectronBridgeStatus();
                if (s.available) { setToast(localize("bridge.restored", "Bridge connection restored."), { kind: "info", ttlMs: 3000, id: "p:bridge-unavailable" }); lastBridgeToastKey = null; }
                else setToast(localize("bridge.stillUnavailable", "Bridge still unavailable ({0}).", s.reason ?? "unknown"), { kind: "warning", ttlMs: 4000, id: "p:bridge-unavailable" });
              },
            },
          });
        }
      } else if (lastBridgeToastKey) {
        lastBridgeToastKey = null;
        setToast(localize("bridge.restored", "Bridge connection restored."), { kind: "info", ttlMs: 3000, id: "p:bridge-unavailable" });
      }
    };
    tick();
    const timer = setInterval(tick, 3000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [setToast]);

  useEffect(() => {
    void casdoorStatus().then(setCasdoorSession).catch(() => setCasdoorSession(null));
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenSafe<CasdoorSessionView>("casdoor://auth", (event) => {
      if (!disposed) setCasdoorSession(event.payload);
    }, () => notifyBridgeUnavailable()).then((cleanup) => {
      if (disposed) cleanup?.(); else unlisten = cleanup ?? undefined;
    });
    return () => { disposed = true; unlisten?.(); };
  }, [notifyBridgeUnavailable]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenSafe<CasdoorLifecycleEvent>("casdoor://lifecycle", async (event) => {
      if (disposed) return;
      if (event.payload.kind === "session-invalidated" || event.payload.kind === "logout" || event.payload.kind === "config-change") setCasdoorSession(null);
      if (event.payload.scopeChanged || !["refresh", "session-invalidated", "config-change"].includes(event.payload.kind)) return;
      sessionStore.getState().reset();
      sessionsStore.setState({ independent: [], workspaces: [], workspaceSessions: {}, currentSessionId: null, drafts: {}, expanded: {} });
      setWorkspaces([]);
      try {
        const listPromise = cwdRef.current.trim() ? piListSessions(cwdRef.current) : Promise.resolve([]);
        const [independent, ws] = await Promise.all([listPromise, piListWorkspaces()]);
        if (disposed) return;
        sessionsStore.getState().setIndependent(independent);
        sessionsStore.getState().setWorkspaces(ws);
        setWorkspaces(ws);
      } catch { if (!disposed) setToast(localize("casdoor.sessionRefreshed", "Enterprise session refreshed; please reload workspace data")); }
    }, () => notifyBridgeUnavailable()).then((cleanup) => { if (disposed) cleanup?.(); else unlisten = cleanup ?? undefined; });
    return () => { disposed = true; unlisten?.(); };
  }, [sessionStore, sessionsStore, setToast, notifyBridgeUnavailable]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenSafe<{ reason?: string }>("ninide://providers-changed", () => {
      if (disposed) return;
      void refreshModelsRef.current();
    }, () => notifyBridgeUnavailable()).then((cleanup) => {
      if (disposed) cleanup?.(); else unlisten = cleanup ?? undefined;
    });
    return () => { disposed = true; unlisten?.(); };
  }, [notifyBridgeUnavailable]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenSafe<{ scope: string }>("ninide://workbench-scope", async () => {
      if (disposed) return;
      sessionStore.getState().reset();
      sessionsStore.setState({ independent: [], workspaces: [], workspaceSessions: {}, currentSessionId: null, drafts: {}, expanded: {} });
      setWorkspaces([]);
      try {
        const listPromise = cwdRef.current.trim() ? piListSessions(cwdRef.current) : Promise.resolve([]);
        const [independent, ws] = await Promise.all([listPromise, piListWorkspaces()]);
        if (disposed) return;
        sessionsStore.getState().setIndependent(independent);
        sessionsStore.getState().setWorkspaces(ws);
        setWorkspaces(ws);
      } catch { if (!disposed) setToast(localize("casdoor.tenantSwitched", "Workspace tenant context switched; please reload session list")); }
    }, () => notifyBridgeUnavailable()).then((cleanup) => { if (disposed) cleanup?.(); else unlisten = cleanup ?? undefined; });
    return () => { disposed = true; unlisten?.(); };
  }, [sessionStore, sessionsStore, setToast, notifyBridgeUnavailable]);

  useEffect(() => {
    let cancelled = false;
    let stop: (() => void) | undefined;
    const attach = (): void => {
      if (cancelled || stop) return;
      const layout = rendererRuntime.context.get("layout") as { getSnapshot?: () => { sidebarCollapsed?: boolean }; subscribe?: (l: (s: { sidebarCollapsed?: boolean }) => void) => () => void } | undefined;
      if (!layout?.getSnapshot) return;
      const getSnapshot = layout.getSnapshot.bind(layout);
      const sync = (snapshot = getSnapshot()): void => { if (!cancelled && typeof snapshot.sidebarCollapsed === "boolean") setSidebarCollapsed(snapshot.sidebarCollapsed); };
      sync();
      stop = layout.subscribe?.(sync);
    };
    attach();
    const offLoaded = rendererRuntime.events.on("plugin/loaded", attach);
    const offProfile = rendererRuntime.events.on("profile/loaded", attach);
    return () => { cancelled = true; offLoaded(); offProfile(); stop?.(); };
  }, [rendererRuntime]);

  useEffect(() => {
    const layout = rendererRuntime.context.get("layout") as { setSidebarCollapsed?: (c: boolean) => void } | undefined;
    layout?.setSidebarCollapsed?.(sidebarCollapsed);
  }, [rendererRuntime, sidebarCollapsed]);

  useEffect(() => {
    let cancelled = false;
    let stop: (() => void) | undefined;
    const attach = (): void => {
      if (cancelled || stop) return;
      const theme = rendererRuntime.context.get("theme") as { getTheme?: () => { active?: { colorScheme?: string } }; subscribe?: (l: (s: { active?: { colorScheme?: string } }) => void) => () => void } | undefined;
      if (!theme?.getTheme) return;
      const getSnapshot = theme.getTheme.bind(theme);

      const sync = (snapshot = getSnapshot()): void => {
        if (cancelled || getStoredThemeName()) return;
        const c = snapshot.active?.colorScheme;
        if (c === "light" || c === "dark") setTheme(c);
      };
      sync();
      stop = theme.subscribe?.(sync);
    };
    attach();
    const offLoaded = rendererRuntime.events.on("plugin/loaded", attach);
    const offProfile = rendererRuntime.events.on("profile/loaded", attach);
    return () => { cancelled = true; offLoaded(); offProfile(); stop?.(); };
  }, [rendererRuntime, setTheme]);

  useEffect(() => {
    registerTelemetryProvider(createConsoleTelemetryProvider({ sink: (e) => console.debug(`[telemetry] ${e.level.toUpperCase()} ${e.name}`, e.props ?? "") }));
    const otlpEndpoint = typeof localStorage !== "undefined" ? localStorage.getItem("ninide.otlp.endpoint") : null;
    if (otlpEndpoint) {
      const otlpConfig: OtlpConfig = { endpoint: otlpEndpoint, serviceName: "ninide" };
      const otlpProvider: TelemetryProvider = {
        id: "otlp", isEnabled: () => true,
        reportEvent: (e) => { void exportEventsBatch([e], otlpConfig, { post: async () => ({ ok: true, status: 200 }) }); },
        reportMetric: () => {},
      };
      registerTelemetryProvider(otlpProvider);
    }
    reportEvent("app_started", "info");
    let telemetryUnlisten: (() => void) | null = null;
    void agentOnPiTelemetryEvent((event) => { if (!event || typeof event.name !== "string") return; reportEvent(event.name, event.level ?? "info", event.props, { ts: event.ts }); })
      .then((unlisten) => { telemetryUnlisten = unlisten; }).catch(() => {});
    void import("@/lib/security/sandboxInit").then((m) => m.tryActivateSandbox()).then((status) => { if (status.activated) console.log(`[NinIDE] OS-level sandbox activated`); }).catch(() => {});
    sessionsStore.getState().setLoading(true);
    (async () => {
      try {
        const result = await piInit();
        cwdRef.current = result.cwd;
        sessionsStore.getState().setHomeCwd(result.cwd);
        setInit(result);
        setCurrentModelId(result.defaultModelId);
        const [independent, registry] = await Promise.all([piListSessions(result.cwd), piListWorkspaceRegistry()]);
        const ws = registry.items;
        sessionsStore.getState().setIndependent(independent);
        sessionsStore.getState().setWorkspaces(ws);
        await Promise.all(
          ws
            .filter((w) => w.cwd && w.cwd !== result.cwd)
            .map(async (w) => {
              const list = await piListSessions(w.cwd).catch(() => null);
              if (list) sessionsStore.getState().setWorkspaceSessions(w.cwd, list);
            }),
        );
        sessionsStore.getState().setCurrent(null);
        sessionsStore.getState().setLoading(false);
        setWorkspaces(ws);
        try { localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY); } catch {}
        const providers = await providersList();
        const providerOptions = flattenModels(providers);
        setModels(providerOptions);
        const refreshedAuth = await piAuthStatus();
        setInit((previous) => previous ? { ...previous, auth: refreshedAuth } : previous);
        if (providerOptions.length > 0) {
          const piDefault = result.defaultModelId;
          setCurrentModelId((previous) =>
            previous && providerOptions.some((model) => model.id === previous)
              ? previous
              : providerOptions.find((model) => model.id === piDefault)?.id ?? providerOptions[0]?.id,
          );
        }
      } catch (e) {
        sessionsStore.getState().setLoading(false);
        const bridge = getElectronBridgeStatus();
        const raw = String(e);
        if (!bridge.available) { notifyBridgeUnavailable(); appLogger.warn("bridge.init.failed", { reason: bridge.reason ?? "unknown" }); }
        setInitError(bridge.available ? raw : `Electron bridge unavailable (${bridge.reason})`);
      }
    })();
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

  useEffect(() => {
    // App always starts fresh on Home / New Chat instead of restoring the last closed session.
  }, [currentEntry?.cwd, currentSessionId]);

  const initCwd = init?.cwd ?? "";
  useEffect(() => {
    if (!initCwd) return;
    let cancelled = false;
    const handle = setTimeout(() => {
      if (cancelled) return;
      void (async () => {
        try {
          const [list, registry] = await Promise.all([piListSessions(initCwd), piListWorkspaceRegistry()]);
          if (cancelled) return;
          sessionsStore.getState().setIndependent(list);
          sessionsStore.getState().setWorkspaces(registry.items);
          setWorkspaces(registry.items);
          await Promise.all(
            registry.items
              .filter((w) => w.cwd && w.cwd !== initCwd)
              .map(async (w) => {
                const wsSessions = await piListSessions(w.cwd).catch(() => null);
                if (!cancelled && wsSessions) sessionsStore.getState().setWorkspaceSessions(w.cwd, wsSessions);
              }),
          );
        } catch (e) { appLogger.warn("sidebar.refresh.failed", { err: String(e) }); }
      })();
    }, 200);
    return () => { cancelled = true; clearTimeout(handle); };
  }, [initCwd, currentSessionId, sessionsStore]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);

      const typedIntoEditable =
        isEditable &&
        (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
          ? target.value.length > 0
          : (target?.textContent?.length ?? 0) > 0);
      if (e.key === "?" && !typedIntoEditable && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); setShortcutsOpen((v) => !v); }

      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key === "/") { e.preventDefault(); setShortcutsOpen((v) => !v); }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === "k" || e.key === "K")) { e.preventDefault(); setSearchOpen(true); }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key === ",") {
        e.preventDefault();
        setSettingsSection("model");
        setSettingsOpen(false);
        setPlaceholderView("Settings");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const target = e.target as HTMLElement | null;
      if (target) { const tag = target.tagName; if (tag === "INPUT" || tag === "TEXTAREA" || target.isContentEditable) return; }
      if (e.key.toLowerCase() === "b" || e.key === "\\") { e.preventDefault(); setSidebarCollapsed((c) => !c); }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);

  function lookupSessionTitle(sessionId: string): string | undefined {
    const s = sessionsStore.getState();
    const inTasks = s.independent.find((x) => x.sessionId === sessionId);
    if (inTasks) return inTasks.title;
    for (const cwd of Object.keys(s.workspaceSessions)) {
      const hit = s.workspaceSessions[cwd].find((x) => x.sessionId === sessionId);
      if (hit) return hit.title;
    }
    return undefined;
  }

  const openSettings = useCallback((section?: SettingsSection) => {
    setSettingsSection(section ?? "model");
    setSettingsOpen(false);
    setPlaceholderView("Settings");

    void auditRecord({
      event: "settings.open",
      outcome: "info",
      subject: section ?? "model",
    }).catch(() => undefined);
  }, []);

  const openAccountSettings = useCallback(() => {
    setSettingsSection("account");
    setSettingsOpen(false);
    setPlaceholderView("Settings");
    void casdoorStatus().then(setCasdoorSession).catch(() => setCasdoorSession(null));
  }, []);

  const openSignIn = useCallback(() => {
    setSignInOpen(true);
  }, []);

  const handleLogin = useCallback(() => {
    setSignInOpen(true);
    void auditRecord({
      event: "casdoor.login",
      outcome: "info",
      subject: "sign-in-dialog",
    }).catch(() => undefined);
  }, []);

  const handleLogout = useCallback(async () => {
    try {
      await casdoorLogout();
      setCasdoorSession(null);
      setToast(localize("casdoor.loggedOut", "Signed out of enterprise account"));
      void auditRecord({
        event: "casdoor.logout",
        outcome: "success",
      }).catch(() => undefined);
    } catch (error) {
      setToast(localize("casdoor.logoutFailed", "Sign out failed: {0}", String(error).replace(/^Error:\s*/, "")));
      void auditRecord({
        event: "casdoor.logout",
        outcome: "failure",
        detail: { error: String(error) },
      }).catch(() => undefined);
    }
  }, [setToast]);

  const showToast = useCallback((message: string) => {

    setToast(message, { ttlMs: 2000 });
  }, [setToast]);

  const handlePlaceholder = useCallback((label: string) => {
    if (label === "Notifications" || label === "\u901a\u77e5") { openSettings("notifications"); return; }
    showToast(localize("workbench.unavailable", "{0} is currently unavailable", label));
  }, [openSettings, showToast]);

  const handleNavigate = useCallback((label: string, options?: { tab?: string }) => {
    localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);

    if (options?.tab) requestMarketTab(options.tab);
    else clearRequestedMarketTab();
    setPlaceholderView(label);
    sessionsStore.getState().setCurrent(null);
    sessionStore.getState().reset();
  }, [sessionStore, sessionsStore]);

  const handleSelectKnowledgeFromSearch = useCallback((entryId: string, url?: string) => { localStorage.setItem("ninide.knowledge.target", JSON.stringify({ entryId, url })); handleNavigate("Knowledge Base"); }, [handleNavigate]);
  const handleOpenProjectFromSidebar = useCallback((projectId: string) => { useProjectsStore.getState().setActiveProjectId(projectId); handleNavigate("Projects"); }, [handleNavigate]);

  const handleSendNew = useCallback(async (text: string, content?: UserContentPart[]) => {
    if (STREAM_DEBUG) console.log('[NinIDE] handleSendNew:', { text, cwd: cwdRef.current, modelId: currentModelId });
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
        pendingId, promise, text, content: content ? optimisticContent : undefined, cwd: cwdRef.current, autoModelMode,
        flowDeps: {
          awaitPendingNewSession: optimisticSession.awaitPendingNewSession,
          ...(pendingExpert && pendingExpert.prompt ? { persona: { expertId: pendingExpert.expertId, name: pendingExpert.name, source: pendingExpert.source, ...(pendingExpert.avatarLocal !== undefined ? { avatarLocal: pendingExpert.avatarLocal } : {}), prompt: pendingExpert.prompt } } : {}),
        },
      });
    } catch (e) {
      sessionStore.getState().setError(friendlyError(e));
      sessionStore.getState().popOptimistic();
      sessionStore.getState().setStreaming(false);
      sessionStore.getState().setSession(null);
      sessionsStore.getState().setCurrent(null);
      sessionsStore.getState().remove(pendingId);
      setToast(localize("session.createFailed", "Failed to create session: {0}", friendlyError(e)));
    }
  }, [optimisticSession, sessionStore, sessionsStore, setToast, currentModelId, autoModelMode]);

  const handleSendCurrent = useCallback(async (text: string) => {
    const traceId = generateTrace();
    const log = withTrace(appLogger, traceId);
    log.info("composer.send.current", { sessionId: currentSessionId, textLength: text.length });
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
  }, [currentSessionId, handleSendNew, sessionStore, sessionsStore, notifyBridgeUnavailable, autoModelMode]);

  const handleSendContent = useCallback(async (content: UserContentPart[]) => {
    const traceId = generateTrace();
    const log = withTrace(appLogger, traceId);
    const textPart = content.find((c) => c.type === "text");
    const textForLog = textPart?.text ?? "";
    log.info("composer.send.content", { sessionId: currentSessionId, textLength: textForLog.length });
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
  }, [currentSessionId, handleSendNew, sessionStore, sessionsStore, notifyBridgeUnavailable, autoModelMode]);

  const handleCancel = useCallback(async () => {
    if (!currentSessionId) return;
    try { await piCancel(currentSessionId); } catch (e) {
      sessionStore.getState().setError(friendlyError(e));
      if (isElectronBridgeUnavailable(e)) notifyBridgeUnavailable();
    } finally {
      abandonInFlightStream({ sessionId: currentSessionId, reason: localize("session.userCancelled", "Cancelled by user"), status: "completed" });
    }
  }, [currentSessionId, sessionStore, notifyBridgeUnavailable]);

  const handleRenameTitle = useCallback(async (newTitle: string) => {
    if (!currentEntry) return;
    try { await piRenameSession(currentEntry.sessionId, newTitle, currentEntry.cwd); sessionsStore.getState().upsert({ sessionId: currentEntry.sessionId, title: newTitle }); }
    catch (e) { showToast(localize("session.renameFailed", "Rename failed: {0}", String(e).replace(/^Error:\s*/, ""))); throw e; }
  }, [currentEntry, sessionsStore, showToast]);

  const handleModelChange = useCallback(async (modelId: string) => {
    setAutoModelMode(false);
    setCurrentModelId(modelId);
    if (!currentSessionId) return;
    const trySet = () => piSetModel(currentSessionId, modelId);
    try { await trySet(); }
    catch (e) {
      const msg = String(e);
      if (/incompatible|start_new_session/i.test(msg)) { showToast(localize("model.incompatibleSession", "This session cannot switch to that model; please start a new session")); return; }
      if (/unknown session/i.test(msg)) {
        try { await piLoadSession(currentSessionId, currentEntry?.cwd ?? cwdRef.current); await trySet(); return; }
        catch (e2) { showToast(localize("model.switchFailed", "Model switch failed: {0}", String(e2).replace(/^Error:\s*/, ""))); return; }
      }
      showToast(localize("model.switchFailed", "Model switch failed: {0}", msg.replace(/^Error:\s*/, "")));
    }
  }, [currentSessionId, currentEntry, showToast]);

  const handleAutoModelModeChange = useCallback(async (enabled: boolean) => {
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
  }, [autoModelMode, currentSessionId, currentModelId, currentEntry, showToast]);

  const handleSelectWorkspace = useCallback((newCwd: string) => {
    cwdRef.current = newCwd;
    setSwitchingWorkspace(newCwd);
    setSelectedWorkspaceCwd(newCwd);
    void piCreateWorkspace(newCwd).then(async (created) => {
      const selectedCwd = created?.workspace?.cwd ?? created?.workspace?.path ?? newCwd;
      cwdRef.current = selectedCwd;
      setSelectedWorkspaceCwd(selectedCwd);
      setInit((previous) => previous ? { ...previous, cwd: selectedCwd } : previous);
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
      .catch((error) => { setToast(localize("workspace.unavailable", "Workspace unavailable: {0}", String(error).replace(/^Error:\s*/u, "")), { kind: "warning" }); })
      .finally(() => { setSwitchingWorkspace((current) => (current === newCwd ? null : current)); });
  }, [sessionsStore, setToast]);

  const handleNewSession = useCallback(() => { localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY); setPlaceholderView(null); sessionsStore.getState().setCurrent(null); }, [sessionsStore]);
  const handleGoHome = useCallback(() => { localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY); setPlaceholderView(null); sessionsStore.getState().setCurrent(null); }, [sessionsStore]);
  const handleCloseWorkspace = useCallback(() => {
    cwdRef.current = "";
    setSelectedWorkspaceCwd(null);
    sessionsStore.getState().setHomeCwd("");
    sessionsStore.getState().setCurrent(null);
    localStorage.removeItem(ACTIVE_SESSION_STORAGE_KEY);
    setPlaceholderView(null);
  }, [sessionsStore]);

  const handleSelectSession = useCallback(async (sessionId: string, sessionCwd?: string) => {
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
    }
    finally { sessionStore.getState().setHistoryLoading(sessionId, false); }
  }, [sessionStore, sessionsStore]);

  const handleRewound = useCallback(async () => {
    const id = sessionStore.getState().sessionId;
    if (!id) return;
    sessionStore.getState().setHistoryLoading(id, true);
    try {
      await piLoadSession(id, cwdRef.current);
      const entries = await agentSessionMessages(id);
      const { messages: history } = sessionEntriesToChatMessages(entries);
      useSessionStore.getState().loadHistoryMessages(id, history as unknown as import("@ninide/ui-state/session-store").ChatMessage[]);
    } catch (e) { sessionStore.getState().setError(friendlyError(e)); }
    finally { sessionStore.getState().setHistoryLoading(id, false); }
  }, [sessionStore]);

  const handleForked = useCallback((newId: string) => {
    const cwd = cwdRef.current;
    const oldId = sessionStore.getState().sessionId;
    setPlaceholderView(null);
    sessionsStore.getState().setCurrent(newId);
    sessionsStore.getState().upsert({ sessionId: newId, title: "Forked Chat", cwd });
    sessionStore.getState().setSession(newId);
    if (oldId && oldId !== newId) useFeedbackStore.getState().renameSession(oldId, newId);
    void piLoadSession(newId, cwd).catch((e) => sessionStore.getState().setError(friendlyError(e)));
  }, [sessionStore, sessionsStore]);

  const restoreNavigationLocation = useCallback((offset: -1 | 1) => {
    const result = moveNavigationHistory(navigationHistoryRef.current, offset);
    if (!result.location) return;

    navigationHistoryRef.current = result.history;
    setNavigationHistory(result.history);
    pendingNavigationLocationRef.current = result.location;
    const target = result.location;

    if (target.sessionId) {
      const state = sessionsStore.getState();
      const session = state.independent.find((entry) => entry.sessionId === target.sessionId)
        ?? Object.values(state.workspaceSessions)
          .flat()
          .find((entry) => entry.sessionId === target.sessionId);
      if (target.placeholderView === "Settings") setSettingsSection(target.settingsSection);
      void handleSelectSession(target.sessionId, session?.cwd);
      if (target.placeholderView) setPlaceholderView(target.placeholderView);
      return;
    }

    if (target.placeholderView) {
      if (target.placeholderView === "Settings") setSettingsSection(target.settingsSection);
      handleNavigate(target.placeholderView);
      return;
    }

    handleGoHome();
  }, [handleGoHome, handleNavigate, handleSelectSession, sessionsStore, setPlaceholderView, setSettingsSection]);
  const navigateBack = useCallback(() => restoreNavigationLocation(-1), [restoreNavigationLocation]);
  const navigateForward = useCallback(() => restoreNavigationLocation(1), [restoreNavigationLocation]);

  const handleStartWithExpert = useCallback((agent: AgentEntry, _meta?: { expertId?: string; source?: string }) => {
    const promptBody = agent.raw ? extractMarkdownBody(agent.raw) : agent.description ?? "";
    usePendingExpertStore.getState().set({
      name: agent.name, prompt: promptBody, description: agent.description ?? agent.name,
      expertId: _meta?.expertId ?? agent.name, source: _meta?.source ?? agent.scope ?? "local",
    });
    handleGoHome();
  }, [handleGoHome]);

  const handleLaunchDiscover = useCallback(async (prompt: string, agent?: AgentEntry) => {
    const cwd = cwdRef.current;
    const body = composeDiscoverBody(prompt, agent);
    setPlaceholderView(null);
    const { pendingId, promise } = optimisticSession.ensureNewSession(cwd);
    sessionStore.getState().pushOptimisticUser(body);
    sessionStore.getState().setStreaming(true);
    sessionsStore.getState().upsert({ sessionId: pendingId, title: agent ? agent.name : deriveTitle(prompt), cwd, status: "working" });
    try { await newSessionFlow({ pendingId, promise, text: body, cwd, autoModelMode, flowDeps: { awaitPendingNewSession: optimisticSession.awaitPendingNewSession } }); }
    catch (e) {
      sessionStore.getState().setError(friendlyError(e));
      sessionStore.getState().popOptimistic();
      sessionStore.getState().setStreaming(false);
      sessionStore.getState().setSession(null);
      sessionsStore.getState().setCurrent(null);
      sessionsStore.getState().remove(pendingId);
      showToast(localize("session.launchFailed", "Failed to start: {0}", friendlyError(e)));
    }
  }, [optimisticSession, sessionStore, sessionsStore, showToast, autoModelMode]);

  const handleStartProject = useCallback(async (project: ProjectMeta) => {
    if (project.cwd) cwdRef.current = project.cwd;
    const cwd = cwdRef.current;
    const seed = project.instructions?.trim() ? project.instructions : localize("project.defaultSeed", 'Let\'s get started on the "{0}" project.', project.name);
    setPlaceholderView(null);
    const { pendingId, promise } = optimisticSession.ensureNewSession(cwd);
    sessionStore.getState().pushOptimisticUser(seed);
    sessionStore.getState().setStreaming(true);
    sessionsStore.getState().upsert({ sessionId: pendingId, title: project.name, cwd, status: "working" });
    try { await newSessionFlow({ pendingId, promise, text: seed, cwd, autoModelMode, flowDeps: { awaitPendingNewSession: optimisticSession.awaitPendingNewSession, projectSeed: { id: project.id, name: project.name, instructions: project.instructions }, registerProjectConversation: true } }); }
    catch (e) {
      sessionStore.getState().setError(friendlyError(e));
      sessionStore.getState().popOptimistic();
      sessionStore.getState().setStreaming(false);
      sessionStore.getState().setSession(null);
      sessionsStore.getState().setCurrent(null);
      sessionsStore.getState().remove(pendingId);
      showToast(localize("project.startFailed", "Failed to start project: {0}", friendlyError(e)));
    }
  }, [optimisticSession, sessionStore, sessionsStore, showToast, autoModelMode]);

  const handleStartProjectConversation = useCallback(async (projectId: string, message?: string) => {
    const project = useProjectsStore.getState().projects.find((p) => p.id === projectId);
    if (!project) return;
    const cwd = project.cwd || cwdRef.current;
    const title = message ? deriveTitle(message) : localize("project.chatTitle", "{0} Chat", project.name);
    setPlaceholderView(null);
    const { pendingId, promise } = optimisticSession.ensureNewSession(cwd);
    sessionStore.getState().setStreaming(true);
    sessionsStore.getState().upsert({ sessionId: pendingId, title, cwd, status: message ? "working" : "pending" });
    if (message) sessionStore.getState().pushOptimisticUser(message);
    try { await newSessionFlow({ pendingId, promise, text: message ?? "", cwd, autoModelMode, flowDeps: { awaitPendingNewSession: optimisticSession.awaitPendingNewSession, projectSeed: { id: project.id, name: project.name, instructions: project.instructions }, registerProjectConversation: true } }); }
    catch (e) {
      sessionStore.getState().setError(friendlyError(e));
      sessionStore.getState().popOptimistic();
      sessionStore.getState().setStreaming(false);
      sessionStore.getState().setSession(null);
      sessionsStore.getState().setCurrent(null);
      sessionsStore.getState().remove(pendingId);
      showToast(localize("project.createChatFailed", "Failed to create project conversation: {0}", friendlyError(e)));
    }
  }, [sessionStore, sessionsStore, optimisticSession, showToast, autoModelMode]);

  const handleAgentDied = useCallback(({ reason }: { reason: string }) => {
    console.error('[NinIDE] Agent thread died:', reason);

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
      kind: "error", ttlMs: 0, id: "p:agent-died",
      action: { label: localize("agent.reconnectNow", "Reconnect"), hint: "↵", onClick: () => { void sessionEvents.resubscribe(); setToast(localize("agent.reconnectAttempted", "Attempted to reconnect AI engine."), { kind: "info", ttlMs: 3000, id: "agent-died-resub-attempted" }); } },
    });
    setTimeout(() => { void sessionEvents.resubscribe(); }, 1500);
  }, [sessionStore, setToast, sessionEvents]);
  handleAgentDiedRef.current = handleAgentDied;

  return {
    init, initError, apiReady: init?.auth.ready ?? false,
    toastQueue, dismissToast,
    settingsOpen, settingsSection, shortcutsOpen, searchOpen, trustRequest, placeholderView,
    canNavigateBack: navigationHistory.index > 0,
    canNavigateForward: navigationHistory.index < navigationHistory.entries.length - 1,
    setSettingsOpen, setShortcutsOpen, setSearchOpen, setTrustRequest, setPlaceholderView,
    setSettingsSection,
    feedbackOpen, setFeedbackOpen,
    signInOpen, setSignInOpen, openSignIn, setCasdoorSession,
    dataDirOpen, setDataDirOpen,
    sidebarCollapsed, setSidebarCollapsed,
    currentModelId, setCurrentModelId, autoModelMode, models, workspaces, selectedWorkspaceCwd, switchingWorkspace,
    currentSessionId, currentTitle, streaming,
    casdoorSession, taskRefreshSignal,
    extensionText, extensionTextNonce, extensionUiBySession,
    notifyBridgeUnavailable,
    openSettings, openAccountSettings, handleLogin, handleLogout, showToast, setToast,
    handleNavigate, handleGoHome, handleNewSession, handlePlaceholder, handleOpenProjectFromSidebar,
    navigateBack, navigateForward,
    handleSendNew, handleSendCurrent, handleSendContent, handleCancel,
    handleSelectSession, handleRenameTitle, handleModelChange, handleAutoModelModeChange, handleSelectWorkspace, handleCloseWorkspace,
    handleRewound, handleForked, handleStartWithExpert, handleLaunchDiscover, handleStartProject,
    handleStartProjectConversation, handleSelectKnowledgeFromSearch,
    refreshModels, sessionEvents,
  };
}
