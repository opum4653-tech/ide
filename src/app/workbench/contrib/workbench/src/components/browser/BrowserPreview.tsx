/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { Copy, ExternalLink, FolderOpen, Globe } from "lucide-react";
import { RefreshButton, Select } from "@app/primitives";
import {
  browserRpc,
  resolveBrowserInput,
  type BrowserBridgeStatus,
  type BrowserSettingsState,
  type ExternalBrowserTarget,
} from "../../controller/browserController";

const TARGET_LABELS: Record<ExternalBrowserTarget, string> = {
  default: "system default browser",
  chrome: "Google Chrome",
  edge: "Microsoft Edge",
  brave: "Brave",
  chromium: "Chromium",
  custom: "custom browser",
};

interface BrowserToolMenuItem {
  id: string;
  label: string;
  disabled?: boolean;
  separatorBefore?: boolean;
  onSelect: () => void;
}

interface BrowserPreviewProps {
  url?: string;
  onUrlChange?: (url: string) => void;
  onBackToTools?: () => void;
  onClosePanel?: () => void;
  onMenuItemsChange?: (items: readonly BrowserToolMenuItem[]) => void;
}

/**
 * Official browser panel. NinIDE has no built-in browser: every web page opens in a real
 * Chromium/Chrome/Edge window driven by Playwright. No extension is needed for the agent.
 */
export function BrowserPreview({ url, onMenuItemsChange }: BrowserPreviewProps) {
  const [settings, setSettings] = useState<BrowserSettingsState>({
    externalBrowser: "default",
    externalBrowserPath: "",
  });
  const [status, setStatus] = useState<BrowserBridgeStatus | null>(null);
  const [input, setInput] = useState(url ?? "");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const targetLabel = TARGET_LABELS[settings.externalBrowser] ?? "official browser";

  useEffect(() => {
    if (typeof url === "string") setInput(url);
  }, [url]);

  const refresh = useCallback(() => {
    void browserRpc
      .getBridgeStatus()
      .then((next) => setStatus(next))
      .catch((error) => setMessage(error instanceof Error ? error.message : "Could not read bridge status."));
  }, []);

  useEffect(() => {
    void browserRpc
      .getSettings()
      .then((next) => setSettings(next))
      .catch(() => undefined);
    refresh();
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 15_000);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(id);
    };
  }, [refresh]);

  const updateSettings = useCallback((patch: Partial<BrowserSettingsState>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    void browserRpc
      .updateSettings(patch)
      .then((next) => setSettings(next))
      .catch((error) => setMessage(error instanceof Error ? error.message : "Could not save browser settings."));
  }, []);

  const copy = useCallback((label: string, value: string) => {
    if (!value) return;
    void navigator.clipboard
      .writeText(value)
      .then(() => setMessage(`Copied ${label}.`))
      .catch(() => setMessage(`Select and copy the ${label} manually.`));
  }, []);

  const handleSetup = useCallback(() => {
    setBusy(true);
    setMessage("");
    void browserRpc
      .openExtensionSetup()
      .then(() => setMessage("Opened the extension folder and the browser extensions page."))
      .catch((error) => setMessage(error instanceof Error ? error.message : "Could not open extension setup."))
      .finally(() => {
        setBusy(false);
        refresh();
      });
  }, [refresh]);

  const handleOpen = useCallback(() => {
    const target = resolveBrowserInput(input) || input.trim();
    if (!target) return;
    setBusy(true);
    setMessage("");
    void browserRpc
      .openExternal(target)
      .then((res) => {
        if (!res?.ok) setMessage("Enter a valid web address to open in the official browser.");
      })
      .catch((error) => setMessage(error instanceof Error ? error.message : "Could not open the official browser."))
      .finally(() => setBusy(false));
  }, [input]);

  useEffect(() => {
    if (!onMenuItemsChange) return;
    onMenuItemsChange([
      {
        id: "refresh-browser-status",
        label: "Refresh browser status",
        onSelect: () => refresh(),
      },
      {
        id: "browser-extension-setup",
        label: "Optional extension setup",
        separatorBefore: true,
        disabled: busy,
        onSelect: () => handleSetup(),
      },
    ]);
  }, [busy, handleSetup, onMenuItemsChange, refresh]);

  return (
    <div className="browser-preview" role="region" aria-label="Official browser">
      <div className="browser-preview__viewport">
        <div className="browser-preview__empty browser-external-panel" data-testid="browser-external-panel">
          <Globe size={22} className="browser-preview__empty-icon" aria-hidden="true" />
          <strong>Official browser</strong>
          <span>
            Pages open in {targetLabel} as a real browser window. The agent drives it with Playwright. No
            extension is needed. NinIDE does not use a built-in or custom browser.
          </span>

          <div className="browser-settings-grid">
            <div className="browser-settings-row">
              <span>Official browser</span>
              <Select
                aria-label="Official browser"
                value={settings.externalBrowser}
                onValueChange={(val) => updateSettings({ externalBrowser: val as ExternalBrowserTarget })}
              >
                <option value="default">System default</option>
                <option value="chrome">Google Chrome</option>
                <option value="edge">Microsoft Edge</option>
                <option value="brave">Brave</option>
                <option value="chromium">Chromium</option>
                <option value="custom">Custom path</option>
              </Select>
            </div>
            {settings.externalBrowser === "custom" && (
              <div className="browser-settings-row">
                <span>Browser path</span>
                <input
                  type="text"
                  className="browser-settings-input"
                  aria-label="Browser path"
                  value={settings.externalBrowserPath}
                  onChange={(e) => updateSettings({ externalBrowserPath: e.target.value })}
                  placeholder="C:\\Program Files\\...\\chrome.exe"
                />
              </div>
            )}
          </div>

          <div className="browser-external-panel__actions">
            <input
              type="text"
              className="browser-settings-input"
              aria-label="Open URL"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleOpen();
              }}
              placeholder="Enter URL (localhost:3000, https://...)"
            />
            <button type="button" className="browser-external-panel__button" disabled={busy || !input.trim()} onClick={handleOpen}>
              <ExternalLink size={12} /> Open in browser
            </button>
          </div>

          <div className="browser-external-panel__status">
            <span
              className={
                status?.connected
                  ? "browser-external-panel__dot browser-external-panel__dot--on"
                  : "browser-external-panel__dot"
              }
              aria-hidden="true"
            />
            <span>{status?.connected ? "Browser running" : "Browser starts on first request"}</span>
            {!onMenuItemsChange && (
              <RefreshButton
                className="browser-external-panel__icon"
                aria-label="Refresh browser status"
                iconSize={12}
                onRefresh={refresh}
              />
            )}
          </div>

          {status?.lastError && <span className="browser-external-panel__error">{status.lastError}</span>}

          {!onMenuItemsChange && (
            <div className="browser-external-panel__actions">
              <button type="button" className="browser-external-panel__button" disabled={busy} onClick={handleSetup}>
                <FolderOpen size={12} /> Optional extension setup
              </button>
            </div>
          )}

          {status && status.bridgeConnected === false && (
            <div className="browser-external-panel__steps">
              <span>1. Optional: click Optional extension setup to open the extension folder.</span>
              <span>2. Turn on Developer mode and click Load unpacked.</span>
              <span>3. Select the extension folder. Port and token are built in and connect automatically.</span>
            </div>
          )}

          {status && (
            <div className="browser-external-panel__bridge">
              <div className="browser-external-panel__row">
                <span>Port</span>
                <code>{status.port}</code>
                <button
                  type="button"
                  className="browser-external-panel__icon"
                  aria-label="Copy bridge port"
                  onClick={() => copy("port", String(status.port))}
                >
                  <Copy size={11} />
                </button>
              </div>
              <div className="browser-external-panel__row">
                <span>Token</span>
                <code title={status.token}>{status.token ? `${status.token.slice(0, 10)}…` : ""}</code>
                <button
                  type="button"
                  className="browser-external-panel__icon"
                  aria-label="Copy bridge token"
                  onClick={() => copy("token", status.token)}
                >
                  <Copy size={11} />
                </button>
              </div>
              <div className="browser-external-panel__row">
                <span>Extension folder</span>
                <code title={status.extensionPath}>{status.extensionPath || "not found"}</code>
                <button
                  type="button"
                  className="browser-external-panel__icon"
                  aria-label="Copy extension folder path"
                  onClick={() => copy("extension folder path", status.extensionPath)}
                >
                  <Copy size={11} />
                </button>
              </div>
            </div>
          )}

          {message && <span className="browser-external-panel__message">{message}</span>}
        </div>
      </div>
    </div>
  );
}
