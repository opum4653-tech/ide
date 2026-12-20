/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Eraser, ExternalLink, FolderOpen, RotateCw, Trash2, X } from "lucide-react";
import { Select, Tabs, TabsList, TabsTrigger, Tooltip } from "@app/ui-primitives";
import type {
  BrowserBookmarkEntry,
  BrowserDownloadItem,
  BrowserHistoryItem,
  BrowserInspectedElement,
  BrowserProfileKind,
  BrowserProjectReviewAudit,
  BrowserSearchEngine,
  BrowserSettingsState,
  BrowserTabState,
  BrowserTelemetryBundle,
} from "../../controller/browserController";
import type { BrowserDrawerTab } from "./BrowserAddressBar";
import { BrowserApplicationPanel } from "./BrowserApplicationPanel";
import { BrowserConsolePanel } from "./BrowserConsolePanel";
import { BrowserElementsPanel } from "./BrowserElementsPanel";
import { BrowserNetworkPanel } from "./BrowserNetworkPanel";
import { BrowserReviewPanel } from "./BrowserReviewPanel";
import { BrowserTabSwitcher } from "./BrowserTabSwitcher";

interface BrowserDrawerProps {
  tab: Exclude<BrowserDrawerTab, null>;
  tabs: readonly BrowserTabState[];
  activeTabId: string;
  activeTabUrl: string;
  telemetry: BrowserTelemetryBundle;
  bookmarks: readonly BrowserBookmarkEntry[];
  history: readonly BrowserHistoryItem[];
  downloads: readonly BrowserDownloadItem[];
  settings: BrowserSettingsState;
  inspectedElement: BrowserInspectedElement | null;
  inspectMode: boolean;
  auditReport: BrowserProjectReviewAudit | null;
  auditRunning: boolean;
  onSelectTab: (tab: BrowserDrawerTab) => void;
  onSwitchTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onNewTab: (profile: BrowserProfileKind) => void;
  onTogglePin: (tabId: string) => void;
  onToggleMute: (tabId: string) => void;
  onNavigate: (url: string) => void;
  onRemoveBookmark: (idOrUrl: string) => void;
  onClearHistory: () => void;
  onClearTelemetry: () => void;
  onClearProfileData: (profile: BrowserProfileKind) => void;
  onUpdateSettings: (patch: Partial<BrowserSettingsState>) => void;
  onToggleInspectMode: () => void;
  onInspectSelector: (selector: string) => void;
  onHighlightSelector: (selector: string) => void;
  onSendElementToAi: (element: BrowserInspectedElement) => void;
  onEvalConsole: (expression: string) => Promise<{ ok: boolean; output: string; isError: boolean }>;
  onRunAudit: () => void;
  onSendAuditToAi: (audit: BrowserProjectReviewAudit) => void;
  onDownloadAction: (downloadId: string, action: "open" | "reveal" | "cancel" | "retry") => void;
}

const DRAWER_TABS = [
  "tabs",
  "elements",
  "console",
  "network",
  "errors",
  "application",
  "audit",
  "bookmarks",
  "history",
  "downloads",
  "settings",
] as const;

export function BrowserDrawer({
  tab,
  tabs,
  activeTabId,
  activeTabUrl,
  telemetry,
  bookmarks,
  history,
  downloads,
  settings,
  inspectedElement,
  inspectMode,
  auditReport,
  auditRunning,
  onSelectTab,
  onSwitchTab,
  onCloseTab,
  onNewTab,
  onTogglePin,
  onToggleMute,
  onNavigate,
  onRemoveBookmark,
  onClearHistory,
  onClearTelemetry,
  onClearProfileData,
  onUpdateSettings,
  onToggleInspectMode,
  onInspectSelector,
  onHighlightSelector,
  onSendElementToAi,
  onEvalConsole,
  onRunAudit,
  onSendAuditToAi,
  onDownloadAction,
}: BrowserDrawerProps) {
  return (
    <section className="browser-drawer" aria-label="Browser developer and manager drawer">
      <header className="browser-drawer__head">
        <Tabs value={tab} onValueChange={(v) => onSelectTab(v as Exclude<BrowserDrawerTab, null>)}>
          <TabsList className="browser-drawer__tabs">
            {DRAWER_TABS.map((k) => (
              <TabsTrigger
                key={k}
                value={k}
                className={`browser-drawer__tab${tab === k ? " browser-drawer__tab--active" : ""}`}
              >
                {k === "tabs"
                  ? `Tabs (${tabs.length})`
                  : k === "console"
                    ? `Console (${telemetry.console.length})`
                    : k === "network"
                      ? `Network (${telemetry.network.length})`
                      : k === "errors"
                        ? `Errors (${telemetry.errors.length})`
                        : k === "application"
                          ? "App"
                          : k === "audit"
                            ? auditReport
                              ? `Audit (${auditReport.summary.score})`
                              : "Audit"
                            : k.charAt(0).toUpperCase() + k.slice(1)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <div className="browser-drawer__actions">
          {(tab === "console" || tab === "network" || tab === "errors") && (
            <Tooltip content="Clear captured logs" side="top">
              <button type="button" className="browser-drawer__icon-btn" aria-label="Clear captured logs" onClick={onClearTelemetry}>
                <Eraser size={12} />
              </button>
            </Tooltip>
          )}
          {tab === "history" && history.length > 0 && (
            <Tooltip content="Clear browsing history" side="top">
              <button type="button" className="browser-drawer__icon-btn" aria-label="Clear browsing history" onClick={onClearHistory}>
                <Trash2 size={12} />
              </button>
            </Tooltip>
          )}
          <Tooltip content="Close drawer" side="top">
            <button
              type="button"
              className="browser-drawer__icon-btn"
              aria-label="Close drawer"
              onClick={() => onSelectTab(null)}
            >
              <X size={13} />
            </button>
          </Tooltip>
        </div>
      </header>

      <div className="browser-drawer__body">
        {tab === "tabs" && (
          <BrowserTabSwitcher
            tabs={tabs}
            activeTabId={activeTabId || null}
            onSelect={onSwitchTab}
            onClose={onCloseTab}
            onNewTab={onNewTab}
            onTogglePin={onTogglePin}
            onToggleMute={onToggleMute}
          />
        )}

        {tab === "elements" && (
          <BrowserElementsPanel
            element={inspectedElement}
            inspectMode={inspectMode}
            onToggleInspectMode={onToggleInspectMode}
            onInspectSelector={onInspectSelector}
            onHighlightSelector={onHighlightSelector}
            onSendElementToAi={onSendElementToAi}
          />
        )}

        {tab === "console" && (
          <BrowserConsolePanel logs={telemetry.console} onEval={onEvalConsole} />
        )}

        {tab === "network" && (
          <BrowserNetworkPanel tabId={activeTabId} pageUrl={activeTabUrl} entries={telemetry.network} />
        )}

        {tab === "application" && (
          <BrowserApplicationPanel tabId={activeTabId} />
        )}

        {tab === "audit" && (
          <BrowserReviewPanel
            audit={auditReport}
            running={auditRunning}
            onRunAudit={onRunAudit}
            onHighlightSelector={onHighlightSelector}
            onSendAuditToAi={onSendAuditToAi}
          />
        )}

        {tab === "errors" && (
          telemetry.errors.length === 0 ? (
            <div className="browser-preview__console-empty">No uncaught page errors recorded.</div>
          ) : (
            telemetry.errors.map((err) => (
              <div key={err.id} className="browser-preview__console-row browser-preview__console-row--error">
                <span className="browser-preview__console-time">{err.line ?? "-"}</span>
                <span className="browser-preview__console-msg">{err.message}</span>
              </div>
            ))
          )
        )}

        {tab === "bookmarks" && (
          bookmarks.length === 0 ? (
            <div className="browser-preview__console-empty">No bookmarks saved yet.</div>
          ) : (
            bookmarks.map((bm) => (
              <div key={bm.id} className="browser-drawer__list-row">
                <button type="button" className="browser-drawer__link" onClick={() => onNavigate(bm.url)}>
                  <span>{bm.title}</span>
                  <small>{bm.url}</small>
                </button>
                <Tooltip content="Remove bookmark" side="top">
                  <button type="button" className="browser-drawer__icon-btn" onClick={() => onRemoveBookmark(bm.id)} aria-label="Delete bookmark">
                    <Trash2 size={12} />
                  </button>
                </Tooltip>
              </div>
            ))
          )
        )}

        {tab === "history" && (
          history.length === 0 ? (
            <div className="browser-preview__console-empty">History is empty.</div>
          ) : (
            history.slice(0, 80).map((item) => (
              <div key={item.id} className="browser-drawer__list-row">
                <button type="button" className="browser-drawer__link" onClick={() => onNavigate(item.url)}>
                  <span>{item.title}</span>
                  <small>{item.url} · {item.profile}</small>
                </button>
              </div>
            ))
          )
        )}

        {tab === "downloads" && (
          downloads.length === 0 ? (
            <div className="browser-preview__console-empty">No downloads in this session.</div>
          ) : (
            downloads.map((dl) => (
              <div key={dl.id} className="browser-drawer__list-row">
                <div className="browser-drawer__link">
                  <span>
                    {dl.filename} ({dl.state}
                    {dl.totalBytes > 0 ? ` · ${Math.min(100, Math.round((dl.receivedBytes / dl.totalBytes) * 100))}%` : ""})
                  </span>
                  <small>{dl.savePath}</small>
                </div>
                <div className="browser-drawer__actions">
                  {dl.state === "completed" && (
                    <>
                      <Tooltip content="Open file" side="top">
                        <button type="button" className="browser-drawer__icon-btn" aria-label="Open file" onClick={() => onDownloadAction(dl.id, "open")}>
                          <ExternalLink size={12} />
                        </button>
                      </Tooltip>
                      <Tooltip content="Show in folder" side="top">
                        <button type="button" className="browser-drawer__icon-btn" aria-label="Show in folder" onClick={() => onDownloadAction(dl.id, "reveal")}>
                          <FolderOpen size={12} />
                        </button>
                      </Tooltip>
                    </>
                  )}
                  {dl.state === "progressing" && (
                    <Tooltip content="Cancel download" side="top">
                      <button type="button" className="browser-drawer__icon-btn" aria-label="Cancel download" onClick={() => onDownloadAction(dl.id, "cancel")}>
                        <X size={12} />
                      </button>
                    </Tooltip>
                  )}
                  {(dl.state === "cancelled" || dl.state === "interrupted") && (
                    <Tooltip content="Retry download" side="top">
                      <button type="button" className="browser-drawer__icon-btn" aria-label="Retry download" onClick={() => onDownloadAction(dl.id, "retry")}>
                        <RotateCw size={12} />
                      </button>
                    </Tooltip>
                  )}
                </div>
              </div>
            ))
          )
        )}

        {tab === "settings" && (
          <div className="browser-settings-grid">
            <div className="browser-settings-row">
              <span>Search engine</span>
              <Select
                aria-label="Search engine"
                value={settings.searchEngine}
                onValueChange={(val) => onUpdateSettings({ searchEngine: val as BrowserSearchEngine })}
              >
                <option value="duckduckgo">DuckDuckGo</option>
                <option value="google">Google</option>
                <option value="bing">Bing</option>
              </Select>
            </div>
            <div className="browser-settings-row">
              <span>Default profile</span>
              <Select
                aria-label="Default profile"
                value={settings.defaultProfile === "ephemeral" ? "ephemeral" : "user"}
                onValueChange={(val) => onUpdateSettings({ defaultProfile: val as BrowserProfileKind })}
              >
                <option value="user">User (Persistent)</option>
                <option value="ephemeral">Private (Ephemeral)</option>
              </Select>
            </div>
            <label className="browser-settings-check">
              <input type="checkbox" checked={settings.confirmDownloads} onChange={(e) => onUpdateSettings({ confirmDownloads: e.target.checked })} />
              <span>Confirm downloads before saving</span>
            </label>
            <label className="browser-settings-check">
              <input type="checkbox" checked={settings.confirmUploads} onChange={(e) => onUpdateSettings({ confirmUploads: e.target.checked })} />
              <span>Confirm agent file uploads</span>
            </label>
            <label className="browser-settings-check">
              <input type="checkbox" checked={settings.confirmSensitiveForms} onChange={(e) => onUpdateSettings({ confirmSensitiveForms: e.target.checked })} />
              <span>Confirm sensitive password/payment forms</span>
            </label>
            <label className="browser-settings-check">
              <input type="checkbox" checked={settings.strictOriginPrompt} onChange={(e) => onUpdateSettings({ strictOriginPrompt: e.target.checked })} />
              <span>Prompt before agent visits new origins</span>
            </label>
            <div className="browser-settings-actions">
              <Tooltip content="Clear isolated agent session data" side="top">
                <button type="button" className="browser-icon-btn" aria-label="Clear agent profile data" onClick={() => onClearProfileData("agent")}>
                  <Eraser size={12} />
                </button>
              </Tooltip>
              <Tooltip content="Clear user browsing profile data" side="top">
                <button type="button" className="browser-icon-btn" aria-label="Clear user profile data" onClick={() => onClearProfileData("user")}>
                  <Trash2 size={12} />
                </button>
              </Tooltip>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
