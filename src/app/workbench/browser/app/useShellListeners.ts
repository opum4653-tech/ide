/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { localize } from "@app/nls";
import {
  ninsorAgentListSessions,
  ninsorAgentListWorkspaces,
  type WorkspaceInfo,
} from "@app/contract/ninsorAgentClient";
import {
  fetchDiagnosticsReportText,
  getElectronBridgeStatus,
  installRendererDiagnosticWatchdogs,
  listenSafe,
  type DiagnosticsIncidentItem,
} from "@app/platform/electronApi";
import { getStoredThemeName, type useTheme } from "@app/theme/client";
import { useSessionStore } from "@app/state/sessionStore";
import { useLiveStatusStore } from "@app/state/liveStatusStore";
import { useSessionsStore } from "@/stores/sessionsStore";
import { casdoorStatus, type CasdoorSessionView } from "@/lib/casdoor/casdoorClient";
import type { CasdoorLifecycleEvent } from "@app/authCasdoor";
import type { getRendererPluginRuntime } from "@/lib/runtime/rendererPluginRuntime";
import type { SettingsSection, ToastOptions } from "./types";

export interface UseShellListenersDeps {
  sessionStore: typeof useSessionStore;
  sessionsStore: typeof useSessionsStore;
  rendererRuntime: ReturnType<typeof getRendererPluginRuntime>;
  cwdRef: MutableRefObject<string>;
  refreshModelsRef: MutableRefObject<() => Promise<void>>;
  sidebarCollapsed: boolean;
  setToast: (message: string, opts?: ToastOptions) => void;
  notifyBridgeUnavailable: () => void;
  setCasdoorSession: Dispatch<SetStateAction<CasdoorSessionView | null>>;
  setWorkspaces: Dispatch<SetStateAction<WorkspaceInfo[]>>;
  setSidebarCollapsed: Dispatch<SetStateAction<boolean>>;
  setTheme: ReturnType<typeof useTheme>["setTheme"];
  setSearchOpen: Dispatch<SetStateAction<boolean>>;
  setSettingsSection: Dispatch<SetStateAction<SettingsSection>>;
  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setPlaceholderView: Dispatch<SetStateAction<string | null>>;
}

export function useShellListeners(deps: UseShellListenersDeps): void {
  const {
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
  } = deps;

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

  useEffect(() => {
    let lastBridgeToastKey: string | null = null;
    let cancelled = false;
    const applyStatus = (status: { available: boolean; reason?: string; apiVersion?: number }) => {
      if (cancelled) return;
      if (!status.available) {
        const reason = status.reason ?? "unknown";
        if (lastBridgeToastKey !== reason) {
          lastBridgeToastKey = reason;
          const baseMessage = reason === "preload-not-loaded"
            ? localize("bridge.unavailable", "Electron bridge is unavailable. Please restart or rebuild the app.")
            : localize("bridge.unsupportedVersion", "Unsupported bridge version (apiVersion={0}). Please restart or rebuild the app.", status.apiVersion ?? "?");
          setToast(baseMessage, {
            kind: "warning",
            ttlMs: 0,
            id: "p:bridge-unavailable",
            action: {
              label: localize("common.retry", "Retry"),
              hint: "↵",
              onClick: () => {
                const s = getElectronBridgeStatus();
                if (s.available) {
                  setToast(localize("bridge.restored", "Bridge connection restored."), { kind: "info", ttlMs: 3000, id: "p:bridge-unavailable" });
                  lastBridgeToastKey = null;
                } else {
                  setToast(localize("bridge.stillUnavailable", "Bridge still unavailable ({0}).", s.reason ?? "unknown"), { kind: "warning", ttlMs: 4000, id: "p:bridge-unavailable" });
                }
              },
            },
          });
        }
      } else if (lastBridgeToastKey) {
        lastBridgeToastKey = null;
        setToast(localize("bridge.restored", "Bridge connection restored."), { kind: "info", ttlMs: 3000, id: "p:bridge-unavailable" });
      }
    };
    applyStatus(getElectronBridgeStatus());
    const eventsApi = (window as { api?: { events?: { onBridgeStatusChange?: (fn: (s: { available: boolean; lastErrorMessage: string | null }) => void) => () => void } } }).api?.events;
    const unsubBridge = eventsApi?.onBridgeStatusChange?.((status) => {
      if (cancelled) return;
      applyStatus({
        available: status.available,
        ...(status.available ? {} : { reason: status.lastErrorMessage ?? "bridge-unavailable" }),
      });
    });
    const onFocus = () => applyStatus(getElectronBridgeStatus());
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      unsubBridge?.();
      window.removeEventListener("focus", onFocus);
    };
  }, [setToast]);

  useEffect(() => {
    void casdoorStatus().then(setCasdoorSession).catch(() => setCasdoorSession(null));
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenSafe<CasdoorSessionView>("casdoor://auth", (event) => {
      if (!disposed) {
        setCasdoorSession(event.payload);
        useLiveStatusStore.getState().bumpAuth();
      }
    }, () => notifyBridgeUnavailable()).then((cleanup) => {
      if (disposed) cleanup?.();
      else unlisten = cleanup ?? undefined;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [notifyBridgeUnavailable, setCasdoorSession]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenSafe<CasdoorLifecycleEvent>("casdoor://lifecycle", async (event) => {
      if (disposed) return;
      if (event.payload.kind === "session-invalidated" || event.payload.kind === "logout" || event.payload.kind === "config-change") {
        setCasdoorSession(null);
      }
      if (event.payload.scopeChanged || !["refresh", "session-invalidated", "config-change"].includes(event.payload.kind)) return;
      sessionStore.getState().reset();
      sessionsStore.setState({ independent: [], workspaces: [], workspaceSessions: {}, currentSessionId: null, drafts: {}, expanded: {} });
      setWorkspaces([]);
      try {
        const listPromise = cwdRef.current.trim() ? ninsorAgentListSessions(cwdRef.current) : Promise.resolve([]);
        const [independent, ws] = await Promise.all([listPromise, ninsorAgentListWorkspaces()]);
        if (disposed) return;
        sessionsStore.getState().setIndependent(independent);
        sessionsStore.getState().setWorkspaces(ws);
        setWorkspaces(ws);
      } catch {
        if (!disposed) setToast(localize("casdoor.sessionRefreshed", "Enterprise session refreshed; please reload workspace data"));
      }
    }, () => notifyBridgeUnavailable()).then((cleanup) => {
      if (disposed) cleanup?.();
      else unlisten = cleanup ?? undefined;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [cwdRef, sessionStore, sessionsStore, setCasdoorSession, setToast, setWorkspaces, notifyBridgeUnavailable]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenSafe<{ reason?: string }>("app://providers-changed", () => {
      if (disposed) return;
      useLiveStatusStore.getState().bumpProviders();
      void refreshModelsRef.current();
    }, () => notifyBridgeUnavailable()).then((cleanup) => {
      if (disposed) cleanup?.();
      else unlisten = cleanup ?? undefined;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [notifyBridgeUnavailable, refreshModelsRef]);

  useEffect(() => {
    let disposed = false;
    const unlisteners: Array<() => void> = [];
    const sub = <T,>(channel: string, handler: (payload: T) => void) => {
      void listenSafe<T>(channel, (ev) => {
        if (!disposed) handler(ev.payload);
      }, () => notifyBridgeUnavailable()).then((cleanup) => {
        if (disposed) cleanup?.();
        else if (cleanup) unlisteners.push(cleanup);
      });
    };
    const live = useLiveStatusStore.getState;
    sub("app://defaults-changed", () => live().bumpDefaults());
    sub("app://agent-slot-event", () => live().bumpSlots());
    sub<unknown>("diagnostics://incident", (payload) => live().recordIncident(payload));
    sub<{ cwd?: string; path?: string }>("workspace://fs-changed", (payload) => live().bumpFsChange(payload?.cwd, payload?.path));
    sub<{ cwd?: string }>("workspace://git-changed", (payload) => live().bumpGitChange(payload?.cwd));
    sub<{ domain?: string }>("domain://changed", (payload) => {
      const d = payload?.domain;
      if (d === "sessions") live().bumpSessions();
      else if (d === "plugins") live().bumpPlugins();
      else if (d === "commands") live().bumpCommands();
      else if (d === "memory") live().bumpMemory();
      else if (d === "agents") live().bumpAgents();
      else if (d === "audit") live().bumpAudit();
      else if (d === "policy") live().bumpPolicy();
      else if (d === "notify-channels") live().bumpNotifyChannels();
      else if (d === "calendar") live().bumpCalendar();
      else if (d === "browser-app") live().bumpBrowserApp();
    });
    return () => {
      disposed = true;
      for (const stop of unlisteners) stop();
    };
  }, [notifyBridgeUnavailable]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenSafe<{ reason?: string; path?: string }>("app://workspaces-changed", async (event) => {
      if (disposed) return;
      try {
        const ws = await ninsorAgentListWorkspaces();
        if (disposed) return;
        sessionsStore.getState().setWorkspaces(ws);
        setWorkspaces(ws);
        useLiveStatusStore.getState().bumpSessions();
        if (event.payload?.path) {
          sessionsStore.getState().setExpanded(event.payload.path, true);
        }
      } catch {
        // ignore transient refresh failure
      }
    }, () => notifyBridgeUnavailable()).then((cleanup) => {
      if (disposed) cleanup?.();
      else unlisten = cleanup ?? undefined;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [notifyBridgeUnavailable, sessionsStore, setWorkspaces]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listenSafe<{ scope: string }>("app://workbench-scope", async () => {
      if (disposed) return;
      sessionStore.getState().reset();
      sessionsStore.setState({ independent: [], workspaces: [], workspaceSessions: {}, currentSessionId: null, drafts: {}, expanded: {} });
      setWorkspaces([]);
      try {
        const listPromise = cwdRef.current.trim() ? ninsorAgentListSessions(cwdRef.current) : Promise.resolve([]);
        const [independent, ws] = await Promise.all([listPromise, ninsorAgentListWorkspaces()]);
        if (disposed) return;
        sessionsStore.getState().setIndependent(independent);
        sessionsStore.getState().setWorkspaces(ws);
        setWorkspaces(ws);
      } catch {
        if (!disposed) setToast(localize("casdoor.tenantSwitched", "Workspace tenant context switched; please reload session list"));
      }
    }, () => notifyBridgeUnavailable()).then((cleanup) => {
      if (disposed) cleanup?.();
      else unlisten = cleanup ?? undefined;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [cwdRef, sessionStore, sessionsStore, setToast, setWorkspaces, notifyBridgeUnavailable]);

  useEffect(() => {
    let cancelled = false;
    let stop: (() => void) | undefined;
    const attach = (): void => {
      if (cancelled || stop) return;
      const layout = rendererRuntime.context.get("layout") as { getSnapshot?: () => { sidebarCollapsed?: boolean }; subscribe?: (l: (s: { sidebarCollapsed?: boolean }) => void) => () => void } | undefined;
      if (!layout?.getSnapshot) return;
      const getSnapshot = layout.getSnapshot.bind(layout);
      const sync = (snapshot = getSnapshot()): void => {
        if (!cancelled && typeof snapshot.sidebarCollapsed === "boolean") setSidebarCollapsed(snapshot.sidebarCollapsed);
      };
      sync();
      stop = layout.subscribe?.(sync);
    };
    attach();
    const offLoaded = rendererRuntime.events.on("plugin/loaded", attach);
    const offProfile = rendererRuntime.events.on("profile/loaded", attach);
    return () => {
      cancelled = true;
      offLoaded();
      offProfile();
      stop?.();
    };
  }, [rendererRuntime, setSidebarCollapsed]);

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
    return () => {
      cancelled = true;
      offLoaded();
      offProfile();
      stop?.();
    };
  }, [rendererRuntime, setTheme]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key === "k" || e.key === "K")) {
        e.preventDefault();
        setSearchOpen(true);
      }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key === ",") {
        e.preventDefault();
        setSettingsSection("model");
        setSettingsOpen(false);
        setPlaceholderView("Settings");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setPlaceholderView, setSearchOpen, setSettingsOpen, setSettingsSection]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key !== "b" && key !== "\\") return;
      const target = e.target as HTMLElement | null;
      // Rich-text editors (contentEditable, e.g. Tiptap) bind Mod+B to bold formatting;
      // plain textareas/inputs such as the chat composer allow Ctrl+B / Ctrl+\ to toggle the sidebar.
      if (key === "b" && target?.isContentEditable) return;
      e.preventDefault();
      setSidebarCollapsed((c) => !c);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [setSidebarCollapsed]);
}
