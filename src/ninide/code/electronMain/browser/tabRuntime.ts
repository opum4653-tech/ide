/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Menu, WebContentsView, clipboard, shell, type Session, type WebContents } from "electron";
import type { BrowserProfileKind, BrowserSearchEngine, BrowserTabState } from "./types";
import { validateNavigationUrl } from "./security";

export interface ManagedBrowserTab {
  state: BrowserTabState;
  view: WebContentsView;
  userAuthorizedForAgent: boolean;
}

export interface TabWiringCallbacks {
  getSearchEngine: () => BrowserSearchEngine;
  onUpdated: (tabId: string) => void;
  onVisited: (url: string, title: string, profile: BrowserProfileKind) => void;
  onFindResult: (tabId: string, query: string, activeMatchOrdinal: number, matches: number) => void;
  onOpenPopupUrl: (url: string, profile: BrowserProfileKind) => void;
  onInspectConsole: (tabId: string) => void;
  onInspectElementAt?: (tabId: string, x: number, y: number) => void;
  onOpenDevTools?: (tabId: string) => void;
  isInputLocked?: (tabId: string) => boolean;
  isSyntheticInput?: (tabId: string) => boolean;
  onShortcut?: (
    tabId: string,
    action:
      | "reload"
      | "reloadIgnoreCache"
      | "back"
      | "forward"
      | "find"
      | "zoomIn"
      | "zoomOut"
      | "zoomReset"
      | "toggleDevTools"
      | "toggleInspect",
  ) => void;
}

export function createManagedTab(
  tabId: string,
  profile: BrowserProfileKind,
  ses: Session,
  initialUrl: string,
  pinnedAgent: boolean,
  cb: TabWiringCallbacks,
): ManagedBrowserTab {
  const view = new WebContentsView({
    webPreferences: {
      session: ses,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
    },
  });

  const wc = view.webContents;
  const now = Date.now();
  const tab: ManagedBrowserTab = {
    view,
    userAuthorizedForAgent: profile !== "user",
    state: {
      tabId,
      title: initialUrl === "about:blank" ? "New Tab" : initialUrl,
      url: initialUrl,
      loading: false,
      canGoBack: false,
      canGoForward: false,
      zoomFactor: 1,
      profile,
      isSecure: initialUrl.startsWith("https://"),
      crashed: false,
      active: false,
      pinnedAgent,
      createdAt: now,
      updatedAt: now,
    },
  };

  const syncMeta = () => {
    if (wc.isDestroyed()) return;
    const currentUrl = wc.getURL() || tab.state.url;
    tab.state.url = currentUrl;
    tab.state.title = wc.getTitle() || (currentUrl === "about:blank" ? "New Tab" : currentUrl);
    tab.state.canGoBack = wc.navigationHistory.canGoBack();
    tab.state.canGoForward = wc.navigationHistory.canGoForward();
    tab.state.isSecure = currentUrl.startsWith("https://") || currentUrl.startsWith("http://localhost") || currentUrl.startsWith("http://127.0.0.1");
    tab.state.muted = wc.isAudioMuted();
    tab.state.audible = wc.isCurrentlyAudible();
    tab.state.devToolsOpen = wc.isDevToolsOpened();
    tab.state.updatedAt = Date.now();
    cb.onUpdated(tabId);
  };

  wc.on("did-start-loading", () => {
    tab.state.loading = true;
    tab.state.crashed = false;
    tab.state.errorMessage = undefined;
    tab.state.errorCode = undefined;
    syncMeta();
  });

  wc.on("did-stop-loading", () => {
    tab.state.loading = false;
    syncMeta();
  });

  wc.on("did-finish-load", () => {
    tab.state.loading = false;
    syncMeta();
    const loadedUrl = wc.getURL();
    if (loadedUrl && loadedUrl !== "about:blank") {
      cb.onVisited(loadedUrl, wc.getTitle() || loadedUrl, profile);
    }
  });

  wc.on("did-navigate", () => syncMeta());
  wc.on("did-navigate-in-page", () => syncMeta());
  wc.on("page-title-updated", () => syncMeta());
  wc.on("media-started-playing", () => syncMeta());
  wc.on("media-paused", () => syncMeta());
  wc.on("devtools-opened", () => syncMeta());
  wc.on("devtools-closed", () => syncMeta());
  wc.on("page-favicon-updated", (_ev, favicons) => {
    if (Array.isArray(favicons) && favicons[0]) {
      tab.state.favicon = favicons[0];
      cb.onUpdated(tabId);
    }
  });

  wc.on("did-fail-load", (_ev, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    tab.state.loading = false;
    tab.state.errorCode = errorCode;
    tab.state.errorMessage = errorDescription || "Failed to load page";
    if (validatedURL) tab.state.url = validatedURL;
    syncMeta();
  });

  wc.on("render-process-gone", (_ev, details) => {
    tab.state.loading = false;
    tab.state.crashed = true;
    tab.state.errorMessage = `Renderer crashed (${details.reason})`;
    cb.onUpdated(tabId);
  });

  wc.on("will-navigate", (ev, url) => {
    const check = validateNavigationUrl(url, cb.getSearchEngine());
    if (!check.ok) {
      ev.preventDefault();
      tab.state.errorMessage = check.error;
      cb.onUpdated(tabId);
    }
  });

  wc.setWindowOpenHandler(({ url }) => {
    const check = validateNavigationUrl(url, cb.getSearchEngine());
    if (check.ok && check.url !== "about:blank") {
      cb.onOpenPopupUrl(check.url, profile);
    }
    return { action: "deny" };
  });

  wc.on("found-in-page", (_ev, result) => {
    cb.onFindResult(tabId, "", result.activeMatchOrdinal, result.matches);
  });

  wc.on("before-input-event", (ev, input) => {
    if (cb.isInputLocked?.(tabId) && !cb.isSyntheticInput?.(tabId)) {
      ev.preventDefault();
      return;
    }
    if (input.type !== "keyDown" || !cb.onShortcut) return;
    const mod = process.platform === "darwin" ? input.meta : input.control;
    const key = (input.key || "").toLowerCase();
    if (mod && key === "f") {
      ev.preventDefault();
      cb.onShortcut(tabId, "find");
    } else if ((mod && key === "r") || input.key === "F5") {
      ev.preventDefault();
      cb.onShortcut(tabId, input.shift ? "reloadIgnoreCache" : "reload");
    } else if (input.alt && input.key === "ArrowLeft") {
      ev.preventDefault();
      cb.onShortcut(tabId, "back");
    } else if (input.alt && input.key === "ArrowRight") {
      ev.preventDefault();
      cb.onShortcut(tabId, "forward");
    } else if (mod && (key === "=" || key === "+")) {
      ev.preventDefault();
      cb.onShortcut(tabId, "zoomIn");
    } else if (mod && key === "-") {
      ev.preventDefault();
      cb.onShortcut(tabId, "zoomOut");
    } else if (mod && key === "0") {
      ev.preventDefault();
      cb.onShortcut(tabId, "zoomReset");
    } else if (input.key === "F12" || (mod && input.shift && key === "i")) {
      ev.preventDefault();
      cb.onShortcut(tabId, "toggleDevTools");
    } else if (mod && input.shift && key === "c") {
      ev.preventDefault();
      cb.onShortcut(tabId, "toggleInspect");
    }
  });

  wc.on("context-menu", (_ev, params) => {
    if (cb.isInputLocked?.(tabId)) return;
    const template: Electron.MenuItemConstructorOptions[] = [
      { label: "Back", enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
      { label: "Forward", enabled: wc.navigationHistory.canGoForward(), click: () => wc.navigationHistory.goForward() },
      { label: "Reload", click: () => wc.reload() },
      { label: "Hard Reload (Bypass Cache)", click: () => wc.reloadIgnoringCache() },
      { type: "separator" },
      ...(params.selectionText
        ? [{ label: "Copy Selection", click: () => clipboard.writeText(params.selectionText) }]
        : []),
      ...(params.linkURL
        ? [
            {
              label: "Open Link in New Tab",
              click: () => {
                const check = validateNavigationUrl(params.linkURL, cb.getSearchEngine());
                if (check.ok) cb.onOpenPopupUrl(check.url, profile);
              },
            },
            { label: "Copy Link Address", click: () => clipboard.writeText(params.linkURL) },
          ]
        : []),
      { label: "Copy Page URL", click: () => clipboard.writeText(wc.getURL() || tab.state.url) },
      {
        label: "Open in Default Browser",
        enabled: /^https?:\/\//i.test(wc.getURL() || ""),
        click: () => {
          const cur = wc.getURL();
          if (/^https?:\/\//i.test(cur)) void shell.openExternal(cur);
        },
      },
      { type: "separator" },
      {
        label: "Inspect Element",
        click: () => cb.onInspectElementAt?.(tabId, params.x, params.y),
      },
      {
        label: wc.isDevToolsOpened() ? "Close Chromium DevTools" : "Open Chromium DevTools",
        click: () => cb.onOpenDevTools?.(tabId),
      },
      { label: "Open Telemetry Drawer", click: () => cb.onInspectConsole(tabId) },
    ];
    Menu.buildFromTemplate(template).popup();
  });

  return tab;
}

export function safeCloseWebContents(wc: WebContents): void {
  if (wc.isDestroyed()) return;
  try {
    (wc as unknown as { close?: () => void }).close?.();
  } catch {
    // ignore close error
  }
}
