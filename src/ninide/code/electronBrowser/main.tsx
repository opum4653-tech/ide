/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import "./desktopGuard";
import "./rendererNodeShim";
import { bootstrapWindow } from "../../../bootstrapWindow";
bootstrapWindow({ title: "NinIDE" });
import ReactDOM from "react-dom/client";
import App from "@/App";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { GlobalContextMenu } from "@/components/GlobalContextMenu";
import { SkeletonTheme } from "@ninide/ui-primitives";

import "@ninide/ui-theme/styles";
import { initializeThemeSync } from "@ninide/ui-theme/client";

initializeThemeSync();
import { startRendererPluginEventBridge } from "@/lib/runtime/rendererPluginRuntime";
import { installPluginSdkBridge } from "@ninide/ui-runtime/client";
import { localize } from "@ninide/nls";
import { setToast } from "@ninide/ui-state/toast-store";
import { useSessionStore } from "@ninide/ui-state/session-store";
import { abandonInFlightStream } from "@/lib/agent/abandonStream";

import "@/styles/globals.css";

installPluginSdkBridge();

import { bootDraftsPersistence } from "@/stores/draftsPersistence";
bootDraftsPersistence();

let stopRendererPluginBridge: (() => void) | null = null;
const viteHot = (import.meta as ImportMeta & { hot?: { dispose: (cb: () => void) => void } }).hot;
if (viteHot) {
  viteHot.dispose(() => {
    stopRendererPluginBridge?.();
    stopRendererPluginBridge = null;
  });
}
void startRendererPluginEventBridge().then((stop) => {
  if (viteHot && stopRendererPluginBridge === null) stopRendererPluginBridge = stop;
}).catch((error) => {
  console.error("[ninide] renderer plugin bridge failed", error);
});

let lastUnhandledToastKey = "";
window.addEventListener("unhandledrejection", (event) => {
  const reason = event.reason;
  const name = reason && typeof reason === "object" && "name" in reason ? (reason as { name?: string }).name : undefined;
  if (name === "ElectronBridgeUnavailable") {
    console.warn("[NinIDE] unhandled ElectronBridgeUnavailable:", reason);
    return;
  }
  console.error("[NinIDE] unhandled rejection:", reason);
   
  const key = `${name ?? "Error"}::${(reason instanceof Error ? reason.message : String(reason)).slice(0, 80)}`;
  const now = Date.now();
  const last = lastUnhandledToastKey;
  if (last.startsWith(key) && now - Number(last.slice(key.length + 1) || "0") < 5000) return;
  lastUnhandledToastKey = `${key}::${now}`;
  const message = reason instanceof Error ? reason.message : String(reason);
  setToast(localize("app.unhandledErrorToast", "Caught internal error: {0}", message.slice(0, 160)), {
    kind: "error",
    id: "p:unhandled-rejection",
    ttlMs: 0,
    action: {
      label: localize("app.unlockComposer", "Unlock Composer"),
      onClick: () => {
         
        useSessionStore.getState().setError(localize("app.sessionEndedManually", "Manually ended the hung session."));
      },
    },
  });
   
  const sid = useSessionStore.getState().sessionId;
  if (sid && useSessionStore.getState().streaming) {
    useSessionStore.getState().setError(localize("app.sessionInterrupted", "Unhandled exception interrupted the session: {0}", message.slice(0, 80)));
  }
});

let lastWindowErrorKey = "";
window.addEventListener("error", (event) => {

  if (!event.error) return;
  console.error("[NinIDE] window error:", event.error);
  const message = event.error instanceof Error ? event.error.message : String(event.error);
  const key = message.slice(0, 80);
  const now = Date.now();
  if (lastWindowErrorKey === key && now - Number((window as unknown as { __lastWindowErrorAt?: number }).__lastWindowErrorAt ?? 0) < 5000) return;
  lastWindowErrorKey = key;
  (window as unknown as { __lastWindowErrorAt?: number }).__lastWindowErrorAt = now;
  setToast(`Runtime error: ${message.slice(0, 160)}`, { kind: "error", id: "window-error", ttlMs: 8000 });
  const sid = useSessionStore.getState().sessionId;
  if (sid && useSessionStore.getState().streaming) {
    useSessionStore.getState().setError(`Session interrupted: ${message.slice(0, 80)}`);
  }
});

if (typeof PerformanceObserver !== "undefined" && PerformanceObserver.supportedEntryTypes?.includes("longtask")) {
  try {
    const longTaskObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration >= 400) {
          const st = useSessionStore.getState();
          console.warn(
            `[ninide-renderer-stall] UI thread blocked ${Math.round(entry.duration)}ms (streaming=${st.streaming}, phase=${st.phase.kind}, msgs=${st.messages.length})`,
          );
        }
      }
    });
    longTaskObserver.observe({ type: "longtask", buffered: false });
  } catch {
    // Ignore if longtask observer is unavailable
  }
}

if (!(window as unknown as { __NINIDE_BROWSER_BLOCKED__?: boolean }).__NINIDE_BROWSER_BLOCKED__) {
  ReactDOM.createRoot(document.getElementById("root")!).render(

    <SkeletonTheme baseColor="var(--wb-skeleton-base)" highlightColor="var(--wb-skeleton-highlight)">
      <ErrorBoundary>
        <App />
        <GlobalContextMenu />
      </ErrorBoundary>
    </SkeletonTheme>
  );
}

const STREAM_WATCHDOG_MS = 60_000;
const STREAM_WATCHDOG_TICK_MS = 10_000;
let lastStreamChange = Date.now();
let lastStreaming = false;

let watchdogTimer: ReturnType<typeof setTimeout> | null = null;
const fireWatchdog = (): void => {
  lastStreamChange = Date.now();
  const message = "The AI request stopped responding. The current turn was ended. Try again or reload the app.";
  useSessionStore.getState().setError(message);

  const focusedSessionId = useSessionStore.getState().sessionId;
  if (focusedSessionId) {

    abandonInFlightStream({
      sessionId: focusedSessionId,
      reason: "60-second stream watchdog",
      error: {
        message,
        code: "network_error",
      },
    });
  } else {

    useSessionStore.getState().setStreaming(false);
  }
};
useSessionStore.subscribe((state) => {
  const now = Date.now();
  const streaming = state.streaming;
  if (streaming !== lastStreaming) {
    lastStreamChange = now;
    lastStreaming = streaming;
    if (streaming) {

      if (watchdogTimer) clearTimeout(watchdogTimer);
      watchdogTimer = setTimeout(fireWatchdog, STREAM_WATCHDOG_MS);
    } else if (watchdogTimer) {
      clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
    return;
  }

  if (streaming && now - lastStreamChange >= STREAM_WATCHDOG_MS) {
    if (watchdogTimer) clearTimeout(watchdogTimer);
    watchdogTimer = null;
    fireWatchdog();
    return;
  }
  if (streaming) {
    lastStreamChange = now;
    if (watchdogTimer) clearTimeout(watchdogTimer);
    watchdogTimer = setTimeout(fireWatchdog, STREAM_WATCHDOG_MS);
  }
});
