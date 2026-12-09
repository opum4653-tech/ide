/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useRef, useState } from "react";
import { AlertTriangle, ExternalLink, Globe, RefreshCw } from "lucide-react";
import { Tooltip } from "@app/ui-primitives";
import { product } from "@app/product";
import {
  browserRpc,
  type BrowserInspectedElement,
  type BrowserProfileKind,
  type BrowserProjectReviewAudit,
  type BrowserStateSnapshot,
  type BrowserTelemetryBundle,
} from "../../controller/browserController";
import { formatBrowserContextForAiReport, formatElementForAi } from "../../controller/browserFormatters";
import { BrowserAddressBar, type BrowserDrawerTab } from "./BrowserAddressBar";
import { BrowserDialogs } from "./BrowserDialogs";
import { BrowserDrawer } from "./BrowserDrawer";
import { BrowserEmulationBar } from "./BrowserEmulationBar";
import { BrowserFindBar } from "./BrowserFindBar";
import { handleBrowserShortcutKeyDown } from "./browserShortcuts";
import { useBrowserPreviewSync } from "./useBrowserPreviewSync";

interface BrowserPreviewProps {
  url: string;
  onUrlChange?: (url: string) => void;
  onBackToTools?: () => void;
  onClosePanel?: () => void;
}

export function BrowserPreview({ url, onUrlChange, onBackToTools, onClosePanel }: BrowserPreviewProps) {
  const [snapshot, setSnapshot] = useState<BrowserStateSnapshot | null>(null);
  const [input, setInput] = useState(url);
  const [drawerTab, setDrawerTab] = useState<BrowserDrawerTab>(null);
  const [telemetry, setTelemetry] = useState<BrowserTelemetryBundle>({ tabId: "", console: [], network: [], errors: [] });
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState("");
  const [emulationOpen, setEmulationOpen] = useState(false);
  const [inspectedElement, setInspectedElement] = useState<BrowserInspectedElement | null>(null);
  const [auditReport, setAuditReport] = useState<BrowserProjectReviewAudit | null>(null);
  const [auditRunning, setAuditRunning] = useState(false);
  const [overlayBackdrop, setOverlayBackdrop] = useState<string | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const addressInputRef = useRef<HTMLInputElement | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);

  const activeTab = snapshot?.tabs.find((t) => t.tabId === snapshot.activeTabId) ?? null;
  const userTabs = (snapshot?.tabs ?? []).filter((t) => t.profile !== "agent");

  useBrowserPreviewSync({
    url,
    activeTab,
    snapshot,
    drawerTab,
    viewportRef,
    findInputRef,
    onUrlChange,
    setSnapshot,
    setInput,
    setDrawerTab,
    setFindOpen,
    setInspectedElement,
    setTelemetry,
    setOverlayBackdrop,
  });

  const handleSubmitUrl = useCallback(() => {
    const target = input.trim();
    if (!target) return;
    void browserRpc.navigate(target, activeTab?.tabId).catch(() => {});
  }, [input, activeTab?.tabId]);

  const handleNewTab = useCallback((profile: BrowserProfileKind) => {
    const safeProfile: BrowserProfileKind = profile === "ephemeral" ? "ephemeral" : "user";
    void browserRpc.newTab({ url: "about:blank", profile: safeProfile, activate: true }).catch(() => {});
  }, []);

  const handleRunAudit = useCallback(() => {
    if (!activeTab || auditRunning) return;
    setDrawerTab("audit");
    setAuditRunning(true);
    void browserRpc
      .runReviewAudit(activeTab.tabId)
      .then((res) => setAuditReport(res))
      .catch(() => {})
      .finally(() => setAuditRunning(false));
  }, [activeTab, auditRunning]);

  const sendToAiComposer = useCallback((text: string) => {
    window.dispatchEvent(new CustomEvent("app:insert-composer-text", { detail: { text, append: true } }));
  }, []);

  const isBookmarked = Boolean(activeTab?.url && snapshot?.bookmarks.some((b) => b.url === activeTab.url));
  const errorCount = telemetry.errors.length + telemetry.console.filter((c) => c.level === "error").length;

  return (
    <div
      className="browser-preview"
      role="region"
      aria-label={`${product.nameShort} Chromium Browser`}
      onKeyDown={(e) =>
        handleBrowserShortcutKeyDown(e, {
          activeTab,
          defaultProfile: snapshot?.settings.defaultProfile,
          addressInputRef,
          findInputRef,
          onOpenFind: () => setFindOpen(true),
          onNewTab: handleNewTab,
          onToggleEmulation: () => setEmulationOpen((prev) => !prev),
        })
      }
    >
      <BrowserAddressBar
        tab={activeTab}
        tabCount={userTabs.length}
        input={input}
        addressInputRef={addressInputRef}
        onInputChange={setInput}
        onSubmit={handleSubmitUrl}
        onBack={() => void browserRpc.goBack(activeTab?.tabId)}
        onForward={() => void browserRpc.goForward(activeTab?.tabId)}
        onReloadOrStop={() => {
          if (!activeTab) return;
          if (activeTab.loading) void browserRpc.stopLoad(activeTab.tabId);
          else void browserRpc.reload(activeTab.tabId);
        }}
        onHome={() => void browserRpc.navigate(snapshot?.settings.homepage || "about:blank", activeTab?.tabId)}
        bookmarked={isBookmarked}
        onToggleBookmark={() => {
          if (!activeTab?.url) return;
          if (isBookmarked) void browserRpc.removeBookmark(activeTab.url);
          else void browserRpc.addBookmark(activeTab.url, activeTab.title);
        }}
        errorCount={errorCount}
        drawerTab={drawerTab}
        onSelectDrawer={setDrawerTab}
        findOpen={findOpen}
        onToggleFind={() => {
          setFindOpen((prev) => {
            if (prev) void browserRpc.stopFind(activeTab?.tabId);
            return !prev;
          });
        }}
        emulationOpen={emulationOpen}
        onToggleEmulation={() => setEmulationOpen((prev) => !prev)}
        inspectMode={Boolean(activeTab?.inspectMode)}
        onToggleInspectMode={() => void browserRpc.setInspectMode(undefined, activeTab?.tabId)}
        onScreenshot={() => {
          if (!activeTab) return;
          void browserRpc
            .captureScreenshot({ tabId: activeTab.tabId })
            .then((res) => {
              if (res?.savedPath) navigator.clipboard?.writeText(res.savedPath).catch(() => {});
            })
            .catch(() => {});
        }}
        onToggleDevTools={() => void browserRpc.toggleDevTools(activeTab?.tabId)}
        onRunAudit={handleRunAudit}
        detached={Boolean(snapshot?.detached)}
        onToggleDetached={() => void browserRpc.toggleDetached()}
        onDuplicateTab={() => void browserRpc.duplicateTab(activeTab?.tabId)}
        onZoom={(factor) => void browserRpc.setZoom(factor, activeTab?.tabId)}
        onNewProfileTab={handleNewTab}
        onSendContextToAi={() =>
          sendToAiComposer(
            formatBrowserContextForAiReport({
              url: activeTab?.url ?? "",
              logs: telemetry.console,
              network: telemetry.network,
              emulation: activeTab?.emulation,
              inspectedElement,
              audit: auditReport,
            }),
          )
        }
        onOpenExternal={() => void browserRpc.openExternal(activeTab?.url)}
        onBackToTools={onBackToTools}
        onClosePanel={onClosePanel}
      />

      {activeTab?.loading && <div className="browser-preview__loading-bar" aria-hidden="true" />}

      {emulationOpen && activeTab && !snapshot?.detached && (
        <BrowserEmulationBar
          emulation={activeTab.emulation}
          onChange={(patch) => void browserRpc.setEmulation(patch, activeTab.tabId)}
        />
      )}

      {findOpen && activeTab && (
        <BrowserFindBar
          activeTab={activeTab}
          snapshot={snapshot}
          findQuery={findQuery}
          findInputRef={findInputRef}
          onChangeQuery={setFindQuery}
          onClose={() => setFindOpen(false)}
        />
      )}

      <div ref={viewportRef} className="browser-preview__viewport">
        {overlayBackdrop && !snapshot?.detached && !activeTab?.crashed && !activeTab?.errorMessage && (
          <img src={overlayBackdrop} alt="" className="browser-preview__backdrop" aria-hidden="true" />
        )}
        {!activeTab ? (
          <div className="browser-preview__empty">
            <Globe size={24} strokeWidth={1.5} className="browser-preview__empty-icon" aria-hidden="true" />
            <span>Search or enter a URL (`localhost:3000`, `https://...`)</span>
          </div>
        ) : snapshot?.detached ? (
          <div className="browser-preview__empty">
            <ExternalLink size={22} />
            <span>Browser is running in a detached window.</span>
            <Tooltip content="Dock back to sidebar" side="top">
              <button type="button" className="browser-icon-btn" aria-label="Dock back to sidebar" onClick={() => void browserRpc.toggleDetached(false)}>
                <ExternalLink size={13} />
              </button>
            </Tooltip>
          </div>
        ) : (activeTab.crashed || activeTab.errorMessage) ? (
          <div className="browser-preview__error-page">
            <AlertTriangle size={24} />
            <strong>{activeTab.crashed ? "Tab renderer stopped unexpectedly" : "Unable to load page"}</strong>
            <p>{activeTab.errorMessage || "Navigation failed"}</p>
            <div className="browser-preview__quick-actions">
              <Tooltip content="Reload tab" side="top">
                <button type="button" className="browser-icon-btn" aria-label="Reload tab" onClick={() => void browserRpc.reload(activeTab.tabId, true)}>
                  <RefreshCw size={13} />
                </button>
              </Tooltip>
              {activeTab.url && /^https?:\/\//i.test(activeTab.url) && (
                <Tooltip content="Open external browser" side="top">
                  <button type="button" className="browser-icon-btn" aria-label="Open external browser" onClick={() => void browserRpc.openExternal(activeTab.url)}>
                    <ExternalLink size={13} />
                  </button>
                </Tooltip>
              )}
            </div>
          </div>
        ) : null}
      </div>

      {drawerTab && snapshot && (
        <BrowserDrawer
          tab={drawerTab}
          tabs={userTabs}
          activeTabId={activeTab?.tabId ?? ""}
          activeTabUrl={activeTab?.url ?? ""}
          telemetry={telemetry}
          bookmarks={snapshot.bookmarks}
          history={snapshot.history}
          downloads={snapshot.downloads}
          settings={snapshot.settings}
          inspectedElement={inspectedElement}
          inspectMode={Boolean(activeTab?.inspectMode)}
          auditReport={auditReport}
          auditRunning={auditRunning}
          onSelectTab={setDrawerTab}
          onSwitchTab={(tid) => void browserRpc.switchTab(tid)}
          onCloseTab={(tid) => void browserRpc.closeTab(tid)}
          onNewTab={handleNewTab}
          onTogglePin={(tid) => void browserRpc.togglePin(tid)}
          onToggleMute={(tid) => void browserRpc.toggleMute(tid)}
          onNavigate={(targetUrl) => void browserRpc.navigate(targetUrl, activeTab?.tabId)}
          onRemoveBookmark={(id) => void browserRpc.removeBookmark(id)}
          onClearHistory={() => void browserRpc.clearHistory()}
          onClearTelemetry={() => void browserRpc.clearTelemetry(activeTab?.tabId)}
          onClearProfileData={(prof) => void browserRpc.clearProfile(prof)}
          onUpdateSettings={(patch) => void browserRpc.updateSettings(patch)}
          onToggleInspectMode={() => void browserRpc.setInspectMode(undefined, activeTab?.tabId)}
          onInspectSelector={(selector) => {
            if (!activeTab) return;
            void browserRpc
              .inspectElement({ selector, openDrawer: true, tabId: activeTab.tabId })
              .then(setInspectedElement)
              .catch(() => {});
          }}
          onHighlightSelector={(selector) => void browserRpc.highlightElement({ selector, durationMs: 2500, tabId: activeTab?.tabId })}
          onSendElementToAi={(el) => sendToAiComposer(formatElementForAi(el, activeTab?.url ?? ""))}
          onEvalConsole={(expression) => browserRpc.evalConsole(expression, activeTab?.tabId)}
          onRunAudit={handleRunAudit}
          onSendAuditToAi={(audit) =>
            sendToAiComposer(
              formatBrowserContextForAiReport({
                url: activeTab?.url ?? "",
                logs: telemetry.console,
                network: telemetry.network,
                emulation: activeTab?.emulation,
                inspectedElement,
                audit,
              }),
            )
          }
          onDownloadAction={(downloadId, action) => void browserRpc.downloadAction(downloadId, action)}
        />
      )}

      <BrowserDialogs />
    </div>
  );
}
