/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useRef, useState } from "react";
import { Bug, Globe, MousePointer2, Search, Send, Square } from "lucide-react";
import { useLocale } from "@ninide/ui-locale/client";
import { normalizePreviewUrl } from "@ninide/platform/browser-preview";
import { invoke, listen, recordRendererDiagnostic } from "@ninide/platform/electron-api";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  RefreshCwIcon,
  OpenExternalIcon,
} from "@ninide/ui-primitives/icons";
import {
  formatBrowserContextForAi,
  resolveBrowserInput,
  type BrowserConsoleLogEntry,
} from "../controller/browserController";

interface BrowserPreviewProps {
  url: string;
  onUrlChange?: (url: string) => void;
}

type ElectronWebviewElement = HTMLElement & {
  src: string;
  loadURL?: (url: string) => Promise<void> | void;
  canGoBack?: () => boolean;
  canGoForward?: () => boolean;
  goBack?: () => void;
  goForward?: () => void;
  reload?: () => void;
  getWebContentsId?: () => number;
};

interface BrowserAgentState {
  active: boolean;
  status?: string;
  action?: string;
  x?: number;
  y?: number;
  clickPulse?: number;
}

export function BrowserPreview({ url, onUrlChange }: BrowserPreviewProps) {
  const locale = useLocale();
  const t = useCallback((key: string) => locale.t(key), [locale]);

  const initialSafe = normalizePreviewUrl(url) ?? "";
  const [input, setInput] = useState(url);
  const [activeUrl, setActiveUrl] = useState(initialSafe);
  const [loading, setLoading] = useState(false);
  const [wvCanBack, setWvCanBack] = useState(false);
  const [wvCanForward, setWvCanForward] = useState(false);
  const [logs, setLogs] = useState<BrowserConsoleLogEntry[]>([]);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [agentState, setAgentState] = useState<BrowserAgentState>({ active: false });

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void listen<BrowserAgentState>("browser://agent-action", (event) => {
      const payload = event?.payload;
      if (cancelled || !payload) return;
      setAgentState((prev) => ({
        active: payload.active,
        status: payload.status ?? (payload.active ? prev.status : undefined),
        action: payload.action ?? (payload.active ? prev.action : undefined),
        x: payload.x ?? (payload.active ? prev.x : undefined),
        y: payload.y ?? (payload.active ? prev.y : undefined),
        clickPulse: payload.clickPulse ?? prev.clickPulse,
      }));
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const webviewRef = useRef<ElectronWebviewElement | null>(null);
  const currentUrlRef = useRef(initialSafe);
  const initialMountSrcRef = useRef(initialSafe);

  const resolvedTarget = resolveBrowserInput(input);

  const navigate = useCallback(
    (target: string) => {
      const safe = resolveBrowserInput(target);
      if (!safe) return;
      currentUrlRef.current = safe;
      setInput(safe);
      setLoading(true);
      onUrlChange?.(safe);

      if (!activeUrl) {
        initialMountSrcRef.current = safe;
        setActiveUrl(safe);
      } else if (webviewRef.current?.loadURL) {
        void webviewRef.current.loadURL(safe);
      } else if (webviewRef.current) {
        webviewRef.current.src = safe;
      }
    },
    [activeUrl, onUrlChange],
  );

  useEffect(() => {
    const safe = normalizePreviewUrl(url);
    if (safe && safe !== currentUrlRef.current) {
      navigate(safe);
    }
  }, [url, navigate]);

  useEffect(() => {
    const wv = webviewRef.current;
    if (!wv || !activeUrl) return;

    const syncNavState = () => {
      try {
        setWvCanBack(Boolean(wv.canGoBack?.()));
        setWvCanForward(Boolean(wv.canGoForward?.()));
      } catch {
        // webview may not be attached yet
      }
    };
    const onStart = () => setLoading(true);
    const onStop = () => {
      setLoading(false);
      syncNavState();
    };
    const onFail = (event: Event & { errorDescription?: string; validatedURL?: string }) => {
      setLoading(false);
      syncNavState();
      if (event.errorDescription) {
        recordRendererDiagnostic({
          level: "warn",
          category: "browser",
          message: `In-app webview failed load: ${event.errorDescription}`,
          meta: { validatedURL: event.validatedURL },
        });
        setLogs((prev) => [
          ...prev.slice(-49),
          {
            id: `${Date.now()}-${Math.random()}`,
            level: "error",
            message: `Load failed (${event.errorDescription})`,
            source: event.validatedURL,
            timestamp: new Date().toLocaleTimeString(),
          },
        ]);
      }
    };
    const onConsole = (
      event: Event & { level?: number; message?: string; sourceId?: string; line?: number },
    ) => {
      const level = event.level === 2 ? "error" : event.level === 1 ? "warn" : "log";
      if (!event.message) return;
      setLogs((prev) => [
        ...prev.slice(-49),
        {
          id: `${Date.now()}-${Math.random()}`,
          level,
          message: event.message ?? "",
          source: event.sourceId,
          line: event.line,
          timestamp: new Date().toLocaleTimeString(),
        },
      ]);
    };
    const onNavigate = (event: Event & { url?: string }) => {
      if (event.url && event.url !== currentUrlRef.current) {
        currentUrlRef.current = event.url;
        setInput(event.url);
        onUrlChange?.(event.url);
      }
      syncNavState();
    };

    let registeredId: number | undefined;
    const onDomReady = () => {
      syncNavState();
      try {
        const id = wv.getWebContentsId?.();
        if (typeof id === "number" && id > 0) {
          registeredId = id;
          void invoke("browser:register-webview", { webContentsId: id });
        }
      } catch {
        // webview may not be ready
      }
    };

    wv.addEventListener("dom-ready", onDomReady);
    wv.addEventListener("did-start-loading", onStart);
    wv.addEventListener("did-stop-loading", onStop);
    wv.addEventListener("did-fail-load", onFail);
    wv.addEventListener("console-message", onConsole);
    wv.addEventListener("did-navigate", onNavigate);
    wv.addEventListener("did-navigate-in-page", onNavigate);
    return () => {
      wv.removeEventListener("dom-ready", onDomReady);
      wv.removeEventListener("did-start-loading", onStart);
      wv.removeEventListener("did-stop-loading", onStop);
      wv.removeEventListener("did-fail-load", onFail);
      wv.removeEventListener("console-message", onConsole);
      wv.removeEventListener("did-navigate", onNavigate);
      wv.removeEventListener("did-navigate-in-page", onNavigate);
      if (registeredId) {
        void invoke("browser:unregister-webview", { webContentsId: registeredId });
      }
    };
  }, [activeUrl, onUrlChange]);

  const handleGo = useCallback(() => {
    if (resolvedTarget) navigate(resolvedTarget);
  }, [resolvedTarget, navigate]);

  const goBack = useCallback(() => {
    webviewRef.current?.goBack?.();
  }, []);

  const goForward = useCallback(() => {
    webviewRef.current?.goForward?.();
  }, []);

  const refresh = useCallback(() => {
    if (webviewRef.current?.reload) {
      setLoading(true);
      webviewRef.current.reload();
    }
  }, []);

  const openExternal = useCallback(() => {
    const target = currentUrlRef.current || activeUrl;
    if (!target) return;
    invoke("open_url", { url: target }).catch(() => {});
  }, [activeUrl]);

  const sendContextToAi = useCallback(() => {
    const target = currentUrlRef.current || activeUrl;
    const text = formatBrowserContextForAi(target, logs);
    window.dispatchEvent(
      new CustomEvent("ninide:insert-composer-text", { detail: { text, append: true } }),
    );
  }, [activeUrl, logs]);

  const errorCount = logs.filter((l) => l.level === "error").length;

  return (
    <div className="browser-preview" role="region" aria-label={t("browserPreview.title")}>
      <div className="browser-preview__toolbar">
        <button
          type="button"
          className="browser-preview__nav-btn"
          onClick={goBack}
          disabled={!wvCanBack}
          title={t("browserPreview.back")}
          aria-label={t("browserPreview.back")}
        >
          <ChevronLeftIcon size="sm" />
        </button>
        <button
          type="button"
          className="browser-preview__nav-btn"
          onClick={goForward}
          disabled={!wvCanForward}
          title={t("browserPreview.forward")}
          aria-label={t("browserPreview.forward")}
        >
          <ChevronRightIcon size="sm" />
        </button>
        <button
          type="button"
          className="browser-preview__nav-btn"
          onClick={refresh}
          disabled={!activeUrl}
          title={t("browserPreview.refresh")}
          aria-label={t("browserPreview.refresh")}
        >
          <RefreshCwIcon size="sm" />
        </button>
        <input
          className="browser-preview__input"
          type="text"
          value={input}
          placeholder="Search or enter URL (https://, localhost:3000)"
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") handleGo();
          }}
          aria-label={t("browserPreview.urlLabel")}
        />
        <button
          type="button"
          className="browser-preview__nav-btn browser-preview__search-btn"
          onClick={handleGo}
          disabled={!resolvedTarget}
          title="Search or open URL"
          aria-label="Search or open URL"
        >
          <Search size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={"browser-preview__nav-btn" + (consoleOpen ? " browser-preview__nav-btn--active" : "")}
          onClick={() => setConsoleOpen((v) => !v)}
          disabled={!activeUrl}
          title={`Toggle console (${errorCount} errors)`}
          aria-label="Toggle console logs"
        >
          <Bug size={14} strokeWidth={1.75} aria-hidden="true" />
          {errorCount > 0 && <span className="browser-preview__badge">{errorCount}</span>}
        </button>
        <button
          type="button"
          className="browser-preview__nav-btn"
          onClick={sendContextToAi}
          disabled={!activeUrl}
          title="Send page URL & console errors to AI chat"
          aria-label="Send page context to AI"
        >
          <Send size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="browser-preview__nav-btn"
          onClick={openExternal}
          disabled={!activeUrl}
          title={t("browserPreview.openExternal")}
          aria-label={t("browserPreview.openExternal")}
        >
          <OpenExternalIcon size="sm" />
        </button>
        {agentState.active && (
          <div className="browser-preview__agent-controls" role="status">
            <span className="browser-preview__agent-pill">
              {agentState.status || "Exploring"}
            </span>
            <button
              type="button"
              className="browser-preview__stop-btn"
              onClick={() => void invoke("browser:stop-agent")}
              title="Stop browser agent"
              aria-label="Stop browser agent"
            >
              <Square size={10} fill="currentColor" aria-hidden="true" />
              <span>Stop</span>
            </button>
          </div>
        )}
      </div>
      {loading && <div className="browser-preview__loading-bar" aria-hidden="true" />}
      {activeUrl ? (
        <div className="browser-preview__viewport">
          <webview
            ref={webviewRef}
            className="browser-preview__frame"
            src={initialMountSrcRef.current}
          />
          {agentState.active && typeof agentState.x === "number" && typeof agentState.y === "number" && (
            <div className="browser-preview__cursor-layer" aria-hidden="true">
              <div
                className="browser-preview__cursor"
                style={{ transform: `translate(${agentState.x}px, ${agentState.y}px)` }}
              >
                <MousePointer2 size={16} strokeWidth={2} className="browser-preview__cursor-icon" />
                {agentState.action && (
                  <span className="browser-preview__cursor-label">{agentState.action}</span>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="browser-preview__empty">
          <Globe size={24} strokeWidth={1.5} className="browser-preview__empty-icon" aria-hidden="true" />
          <span>Search the web or enter a URL (localhost:3000, https://...)</span>
        </div>
      )}
      {consoleOpen && activeUrl && (
        <div className="browser-preview__console" aria-label="Browser console output">
          <div className="browser-preview__console-head">
            <span>Console ({logs.length})</span>
            <button type="button" onClick={() => setLogs([])}>Clear</button>
          </div>
          <div className="browser-preview__console-list">
            {logs.length === 0 ? (
              <div className="browser-preview__console-empty">No console output yet.</div>
            ) : (
              logs.map((entry) => (
                <div
                  key={entry.id}
                  className={`browser-preview__console-row browser-preview__console-row--${entry.level}`}
                >
                  <span className="browser-preview__console-time">{entry.timestamp}</span>
                  <span className="browser-preview__console-msg">{entry.message}</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
