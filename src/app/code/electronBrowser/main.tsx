/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import "./desktopGuard";
import "./workbench.css";
import { bootstrapWindow } from "../../../bootstrapWindow";
import { product } from "../../platform/environment/common/product";
bootstrapWindow({ title: product.nameShort });
import ReactDOM from "react-dom/client";
import App from "@/App";
import { CursorOverlayApp } from "@/components/companion/CursorOverlayApp";
import { FloatingCompanion } from "@/components/companion/FloatingCompanion";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { GlobalContextMenu } from "@/components/GlobalContextMenu";
import { SkeletonTheme } from "@app/primitives";

import "@app/theme/styles";
import { initializeThemeSync } from "@app/theme/client";

initializeThemeSync();
import { startRendererPluginEventBridge } from "@/lib/runtime/rendererPluginRuntime";
import { installPluginSdkBridge } from "@app/runtime/client";
import { listen } from "@app/platform/electronApi";
import { localize } from "@app/nls";
import { setToast } from "@app/state/toastStore";
import { useSessionStore } from "@app/state/sessionStore";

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
  console.error("[app] renderer plugin bridge failed", error);
});

let lastUnhandledToastKey = "";
window.addEventListener("unhandledrejection", (event) => {
  const reason = event.reason;
  const name = reason && typeof reason === "object" && "name" in reason ? (reason as { name?: string }).name : undefined;
  if (name === "ElectronBridgeUnavailable") {
    console.warn("[App] unhandled ElectronBridgeUnavailable:", reason);
    return;
  }
  console.error("[App] unhandled rejection:", reason);
   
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
  console.error("[App] window error:", event.error);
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
            `[app-renderer-stall] UI thread blocked ${Math.round(entry.duration)}ms (streaming=${st.streaming}, phase=${st.phase.kind}, msgs=${st.messages.length})`,
          );
        }
      }
    });
    longTaskObserver.observe({ type: "longtask", buffered: false });
  } catch {
    // Ignore if longtask observer is unavailable
  }
}

if (!(window as unknown as { __APP_BROWSER_BLOCKED__?: boolean }).__APP_BROWSER_BLOCKED__) {
  const overlayView = new URLSearchParams(window.location.search).get("view");
  if (overlayView === "companion" || overlayView === "cursor") {
    document.documentElement.setAttribute("data-transparent-overlay", "true");
    document.documentElement.style.background = "transparent";
    document.body.style.backgroundColor = "transparent";
    document.getElementById("app-splash")?.remove();
    ReactDOM.createRoot(document.getElementById("root")!).render(
      overlayView === "companion" ? <FloatingCompanion /> : <CursorOverlayApp />,
    );
  } else {
    ReactDOM.createRoot(document.getElementById("root")!).render(
      <SkeletonTheme baseColor="var(--wb-skeleton-base)" highlightColor="var(--wb-skeleton-highlight)">
        <ErrorBoundary>
          <App />
          <GlobalContextMenu />
        </ErrorBoundary>
      </SkeletonTheme>,
    );

    const splash = document.getElementById("app-splash");
    const wordmark = document.getElementById("app-splash-wordmark");
    const shimmerStartMs = 1300;
    const minIntroMs = 3850;
    let introStartedAt: number | null = null;
    let dismissRequested = false;
    let splashDismissed = false;
    let splashShimmerTimer: number | undefined;
    let splashHoldTimer: number | undefined;
    let splashFallbackTimer: number | undefined;
    let unlistenShown: (() => void) | undefined;

    const isReducedMotion = () =>
      document.documentElement.getAttribute("data-reduce-motion") === "true" ||
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

    const hideSplashNow = () => {
      if (splashDismissed || !splash) return;
      splashDismissed = true;
      window.clearTimeout(splashShimmerTimer);
      window.clearTimeout(splashHoldTimer);
      window.clearTimeout(splashFallbackTimer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      unlistenShown?.();
      if (isReducedMotion()) {
        splash.remove();
        return;
      }
      window.requestAnimationFrame(() => {
        splash.classList.add("app-splash--hide", "animate__animated", "animate__fadeOut", "animate__faster");
        window.setTimeout(() => splash.remove(), 360);
      });
    };

    const scheduleDismissIfReady = () => {
      if (splashDismissed || !splash || !dismissRequested || introStartedAt === null) return;
      if (isReducedMotion()) {
        hideSplashNow();
        return;
      }
      const now = typeof performance !== "undefined" ? performance.now() : Date.now();
      const remainingMs = Math.max(0, minIntroMs - (now - introStartedAt));
      if (remainingMs <= 16) {
        hideSplashNow();
      } else if (splashHoldTimer === undefined) {
        splashHoldTimer = window.setTimeout(hideSplashNow, remainingMs);
      }
    };

    const activateIntro = () => {
      if (introStartedAt !== null || splashDismissed || !splash) return;
      introStartedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
      splash.classList.add("app-splash--active");
      if (!isReducedMotion()) {
        splashShimmerTimer = window.setTimeout(() => {
          if (splashDismissed || !splash) return;
          splash.classList.add("app-splash--shining");
          wordmark?.classList.add("ob-shining-text");
        }, shimmerStartMs);
      }
      document.removeEventListener("visibilitychange", onVisibilityChange);
      unlistenShown?.();
      scheduleDismissIfReady();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        activateIntro();
      }
    };

    // Wait until the window actually becomes visible so the typing intro plays in view
    // rather than finishing behind show:false before ready-to-show fires.
    if (document.visibilityState === "visible") {
      window.requestAnimationFrame(activateIntro);
    } else {
      document.addEventListener("visibilitychange", onVisibilityChange);
      void listen("app://window-shown", () => activateIntro())
        .then((stop) => {
          if (introStartedAt !== null || splashDismissed) stop();
          else unlistenShown = stop;
        })
        .catch(() => {});
      window.setTimeout(activateIntro, 800);
    }

    // Safety fallback so a slow/failed optional chunk never traps the splash overlay.
    splashFallbackTimer = window.setTimeout(hideSplashNow, 8500);
    (window as unknown as { __dismissAppSplash?: () => void }).__dismissAppSplash = () => {
      dismissRequested = true;
      scheduleDismissIfReady();
    };
  }
}
