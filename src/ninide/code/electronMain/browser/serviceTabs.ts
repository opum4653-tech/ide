/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { getBrowserSession } from "./profiles";
import { extractOrigin, validateNavigationUrl } from "./security";
import type { BrowserService } from "./service";
import { inspectServiceElementAt, setServiceInspectMode, toggleServiceDevTools } from "./tabOperations";
import { createManagedTab, type ManagedBrowserTab } from "./tabRuntime";
import type { BrowserDownloadEntry, BrowserProfileKind } from "./types";

export interface ServiceTabCallbacks {
  service: BrowserService;
  getTabIdByWc: (wcId: number) => string;
  onDownloadUpdate: (entry: BrowserDownloadEntry) => void;
  onHistoryVisit: (url: string, title: string, profile: BrowserProfileKind) => void;
  onFindMatch: (tabId: string, query: string, activeMatchOrdinal: number, matches: number) => void;
}

export async function provisionManagedServiceTab(
  cb: ServiceTabCallbacks,
  opts: { url?: string; profile?: BrowserProfileKind; pinnedAgent?: boolean },
): Promise<{ tabId: string; managed: ManagedBrowserTab; resolvedUrl: string }> {
  const settings = cb.service.getSettings();
  const profile = opts.profile ?? settings.defaultProfile ?? "user";
  const resolved = validateNavigationUrl(opts.url ?? settings.homepage, settings.searchEngine);
  if (!resolved.ok) throw new Error(resolved.error);

  const ses = getBrowserSession(profile, {
    confirmDownload: async (item) => {
      if (!cb.service.getSettings().confirmDownloads) return true;
      const origin = extractOrigin(item.url);
      const res = await cb.service.requestConfirmation({
        kind: "download",
        title: "Confirm File Download",
        message: `Download "${item.filename}" (${item.mimeType})?`,
        origin,
        details: item.url,
      });
      return res.approved;
    },
    getTabIdForWebContents: (wc) => cb.getTabIdByWc(wc.id),
    onDownloadUpdate: cb.onDownloadUpdate,
  });

  const tabId = `tab-${randomUUID().slice(0, 8)}`;
  const managed = createManagedTab(tabId, profile, ses, resolved.url, Boolean(opts.pinnedAgent), {
    getSearchEngine: () => cb.service.getSettings().searchEngine,
    onUpdated: () => cb.service.notifyStateChange(),
    onVisited: cb.onHistoryVisit,
    onFindResult: cb.onFindMatch,
    onOpenPopupUrl: (url, popupProfile) => {
      void cb.service.createTab({ url, profile: popupProfile, activate: true });
    },
    onInspectConsole: (targetTabId) => {
      cb.service.pushRendererEvent("browser://context-action", { type: "openConsole", tabId: targetTabId });
    },
    onInspectElementAt: (targetTabId, x, y) => {
      void inspectServiceElementAt(cb.service, targetTabId, { x, y }, true).catch(() => {});
    },
    onOpenDevTools: (targetTabId) => {
      toggleServiceDevTools(cb.service, undefined, targetTabId);
    },
    isInputLocked: (targetTabId) => cb.service.isViewportLockedForAgent(targetTabId),
    isSyntheticInput: (targetTabId) => cb.service.cdp.isSyntheticInputActive(targetTabId),
    onShortcut: (targetTabId, action) => {
      const curZoom = cb.service.getTab(targetTabId)?.state.zoomFactor ?? 1;
      if (action === "find") cb.service.pushRendererEvent("browser://context-action", { type: "toggleFind", tabId: targetTabId });
      else if (action === "reload") cb.service.reload(targetTabId, false);
      else if (action === "reloadIgnoreCache") cb.service.reload(targetTabId, true);
      else if (action === "back") cb.service.goBack(targetTabId);
      else if (action === "forward") cb.service.goForward(targetTabId);
      else if (action === "zoomIn") cb.service.setZoom(Math.min(2.5, curZoom + 0.1), targetTabId);
      else if (action === "zoomOut") cb.service.setZoom(Math.max(0.5, curZoom - 0.1), targetTabId);
      else if (action === "zoomReset") cb.service.setZoom(1, targetTabId);
      else if (action === "toggleDevTools") toggleServiceDevTools(cb.service, undefined, targetTabId);
      else if (action === "toggleInspect") void setServiceInspectMode(cb.service, undefined, targetTabId).catch(() => {});
    },
  });

  return { tabId, managed, resolvedUrl: resolved.url };
}
