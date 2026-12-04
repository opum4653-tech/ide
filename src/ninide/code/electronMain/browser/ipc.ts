/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain, type BrowserWindow } from "electron";
import { browserCloseTab, browserGetTabs, browserGoBack, browserGoForward, browserNavigate, browserNewTab, browserReload, browserSwitchTab } from "./automation";
import {
  browserClearSiteData,
  browserDrag,
  browserGetPageSource,
  browserGetResourceContent,
  browserGetResponseBody,
  browserGetStyles,
  browserHighlightElement,
  browserHover,
  browserListPageResources,
  browserOpenDevtools,
  browserReviewAudit,
  browserSetNetworkConditions,
  browserSetStorage,
  browserSetViewport,
  browserUploadFile,
  browserWaitForResponse,
} from "./automationDev";
import { browserGetAccessibilityTree, browserGetDom, browserGetElementInfo, browserGetForms, browserGetLinks, browserGetPageMetadata, browserGetSnapshot } from "./automationInspect";
import { browserClick, browserFill, browserPressKey, browserScreenshot, browserScroll, browserSelect, browserType } from "./automationInteract";
import { browserDownload, browserExecuteScript, browserFindInPage, browserGetConsole, browserGetCookies, browserGetNetwork, browserGetPageErrors, browserGetPerformance, browserGetStorage, browserWaitForNavigation } from "./automationTelemetry";
import { getStorageReport } from "./cdpInspect";
import type { BrowserEmulationPatch } from "./emulation";
import { redactCookieList } from "./redaction";
import { extractOrigin } from "./security";
import { getBrowserService, initBrowserService, type BrowserService } from "./service";
import {
  captureTabScreenshotCdp,
  clearServiceOriginData,
  deleteServiceCookie,
  evalServiceConsole,
  executeServiceDownloadAction,
  getServiceResponseBody,
  highlightServiceElement,
  inspectServiceElementAt,
  mutateServiceStorage,
  runServiceReviewAudit,
  setServiceEmulation,
  setServiceInspectMode,
  showServiceTabContextMenu,
  toggleServiceDevTools,
  toggleServiceMuteTab,
  toggleServicePinTab,
} from "./tabOperations";
import type { BrowserColorScheme, BrowserConfirmationDecision, BrowserNetworkConditionPreset, BrowserProfileKind, BrowserSettings, BrowserViewportBounds } from "./types";

let registered = false;

export function registerBrowserIpc(getWindow: () => BrowserWindow | null): BrowserService {
  const service = initBrowserService(getWindow);
  if (registered) return service;
  registered = true;

  ipcMain.handle("browser:get-state", () => service.getStateSnapshot());
  ipcMain.handle("browser:new-tab", (_e, p?: { url?: string; profile?: BrowserProfileKind; activate?: boolean }) =>
    service.createTab(p ?? {}),
  );
  ipcMain.handle("browser:switch-tab", (_e, p: { tabId: string }) => ({ ok: service.switchTab(String(p?.tabId ?? "")) }));
  ipcMain.handle("browser:close-tab", (_e, p: { tabId: string }) => ({ ok: service.closeTab(String(p?.tabId ?? "")) }));
  ipcMain.handle("browser:duplicate-tab", (_e, p?: { tabId?: string }) => service.duplicateTab(p?.tabId));
  ipcMain.handle("browser:navigate", (_e, p: { url: string; tabId?: string }) =>
    service.navigate(String(p?.url ?? ""), p?.tabId, false),
  );
  ipcMain.handle("browser:go-back", (_e, p?: { tabId?: string }) => ({ ok: service.goBack(p?.tabId) }));
  ipcMain.handle("browser:go-forward", (_e, p?: { tabId?: string }) => ({ ok: service.goForward(p?.tabId) }));
  ipcMain.handle("browser:reload", (_e, p?: { tabId?: string; ignoreCache?: boolean }) => ({
    ok: service.reload(p?.tabId, Boolean(p?.ignoreCache)),
  }));
  ipcMain.handle("browser:stop-load", (_e, p?: { tabId?: string }) => ({ ok: service.stopLoading(p?.tabId) }));
  ipcMain.handle("browser:set-zoom", (_e, p: { zoomFactor: number; tabId?: string }) => ({
    zoomFactor: service.setZoom(Number(p?.zoomFactor ?? 1), p?.tabId),
  }));
  ipcMain.handle("browser:set-bounds", (_e, p: { bounds: BrowserViewportBounds; visible: boolean }) => {
    if (p?.bounds) service.setViewportBounds(p.bounds, Boolean(p.visible));
    return { ok: true };
  });
  ipcMain.handle("browser:set-overlay-hidden", (_e, p: { hidden: boolean }) =>
    service.setOverlayHidden(Boolean(p?.hidden)),
  );
  ipcMain.handle("browser:toggle-detached", (_e, p?: { detached?: boolean }) => ({
    detached: service.toggleDetached(p?.detached),
  }));
  ipcMain.handle("browser:find-in-page", (_e, p: { query: string; forward?: boolean; findNext?: boolean; tabId?: string }) => {
    service.findInPage(String(p?.query ?? ""), p?.forward !== false, Boolean(p?.findNext), p?.tabId);
    return { ok: true };
  });
  ipcMain.handle("browser:stop-find", (_e, p?: { tabId?: string }) => {
    service.stopFindInPage(p?.tabId);
    return { ok: true };
  });
  ipcMain.handle("browser:bookmark-add", (_e, p: { url: string; title?: string }) => ({
    bookmarks: service.addBookmark(String(p?.url ?? ""), p?.title),
  }));
  ipcMain.handle("browser:bookmark-remove", (_e, p: { idOrUrl: string }) => ({
    bookmarks: service.removeBookmark(String(p?.idOrUrl ?? "")),
  }));
  ipcMain.handle("browser:clear-history", () => {
    service.clearHistory();
    return { ok: true };
  });
  ipcMain.handle("browser:clear-profile", async (_e, p: { profile: BrowserProfileKind }) => {
    await service.clearProfile(p?.profile ?? "user");
    return { ok: true };
  });
  ipcMain.handle("browser:update-settings", (_e, p: { settings: Partial<BrowserSettings> }) =>
    service.updateSettings(p?.settings ?? {}),
  );
  ipcMain.handle("browser:open-external", (_e, p?: { url?: string }) => ({ ok: service.openExternal(p?.url) }));
  ipcMain.handle("browser:get-telemetry", (_e, p?: { tabId?: string }) => {
    const tid = p?.tabId ?? service.getStateSnapshot().activeTabId ?? "";
    return {
      tabId: tid,
      console: service.cdp.getConsole(tid),
      network: service.cdp.getNetwork(tid),
      errors: service.cdp.getPageErrors(tid),
    };
  });
  ipcMain.handle("browser:clear-telemetry", (_e, p?: { tabId?: string }) => {
    const tid = p?.tabId ?? service.getStateSnapshot().activeTabId ?? "";
    if (tid) service.cdp.clearTabTelemetry(tid);
    return { ok: true };
  });
  ipcMain.handle("browser:stop-agent", () => {
    service.stopAgent();
    return { ok: true };
  });
  ipcMain.handle("browser:resolve-confirm", (_e, p: { requestId: string; decision: BrowserConfirmationDecision }) => ({
    ok: service.resolveConfirmation(String(p?.requestId ?? ""), p?.decision ?? { approved: false }),
  }));
  ipcMain.handle("browser:toggle-devtools", (_e, p?: { tabId?: string; open?: boolean }) => ({
    devToolsOpen: toggleServiceDevTools(service, p?.open, p?.tabId),
  }));
  ipcMain.handle("browser:set-inspect-mode", async (_e, p?: { enabled?: boolean; tabId?: string }) => ({
    inspectMode: await setServiceInspectMode(service, p?.enabled, p?.tabId),
  }));
  ipcMain.handle(
    "browser:inspect-element",
    (_e, p?: { selector?: string; x?: number; y?: number; backendNodeId?: number; openDrawer?: boolean; tabId?: string }) =>
      inspectServiceElementAt(service, p?.tabId, p ?? {}, Boolean(p?.openDrawer)),
  );
  ipcMain.handle("browser:highlight-element", (_e, p?: { selector?: string; durationMs?: number; tabId?: string }) =>
    highlightServiceElement(service, p ?? {}, p?.tabId),
  );
  ipcMain.handle("browser:set-emulation", (_e, p?: { patch?: BrowserEmulationPatch; tabId?: string }) =>
    setServiceEmulation(service, p?.patch ?? {}, p?.tabId),
  );
  ipcMain.handle("browser:capture-screenshot", (_e, p?: { fullPage?: boolean; savePath?: string; tabId?: string }) => {
    const tab = service.requireTab(p?.tabId);
    return captureTabScreenshotCdp(service.cdp, tab.state.tabId, tab.view.webContents, p ?? {});
  });
  ipcMain.handle("browser:get-response-body", (_e, p: { requestId: string; tabId?: string }) =>
    getServiceResponseBody(service, String(p?.requestId ?? ""), p?.tabId),
  );
  ipcMain.handle("browser:eval-console", (_e, p: { expression: string; tabId?: string }) =>
    evalServiceConsole(service, String(p?.expression ?? ""), p?.tabId),
  );
  ipcMain.handle("browser:get-application-data", async (_e, p?: { tabId?: string }) => {
    const tab = service.requireTab(p?.tabId);
    const wc = tab.view.webContents;
    const currentUrl = wc.getURL();
    const storage = await getStorageReport(service.cdp, tab.state.tabId, wc, "both").catch(() => ({
      origin: extractOrigin(currentUrl),
      localStorage: [],
      sessionStorage: [],
    }));
    const rawCookies = /^https?:\/\//i.test(currentUrl) ? await wc.session.cookies.get({ url: currentUrl }) : [];
    return {
      tabId: tab.state.tabId,
      origin: extractOrigin(currentUrl),
      localStorage: (storage as { localStorage?: unknown[] }).localStorage ?? [],
      sessionStorage: (storage as { sessionStorage?: unknown[] }).sessionStorage ?? [],
      cookies: redactCookieList(rawCookies),
    };
  });
  ipcMain.handle(
    "browser:mutate-storage",
    (_e, p: { kind: "local" | "session"; action: "set" | "remove" | "clear"; key?: string; value?: string; tabId?: string }) =>
      mutateServiceStorage(service, p, p?.tabId),
  );
  ipcMain.handle("browser:delete-cookie", (_e, p: { name: string; url?: string; tabId?: string }) =>
    deleteServiceCookie(service, String(p?.name ?? ""), p?.url, p?.tabId),
  );
  ipcMain.handle("browser:clear-origin-data", (_e, p?: { origin?: string; tabId?: string }) =>
    clearServiceOriginData(service, p?.origin, p?.tabId),
  );
  ipcMain.handle("browser:run-review-audit", (_e, p?: { tabId?: string }) =>
    runServiceReviewAudit(service, p?.tabId),
  );
  ipcMain.handle("browser:toggle-mute", (_e, p?: { tabId?: string }) => ({
    muted: toggleServiceMuteTab(service, p?.tabId),
  }));
  ipcMain.handle("browser:toggle-pin", (_e, p?: { tabId?: string }) => ({
    pinned: toggleServicePinTab(service, p?.tabId),
  }));
  ipcMain.handle("browser:show-tab-menu", (_e, p: { tabId: string }) => ({
    ok: showServiceTabContextMenu(service, String(p?.tabId ?? "")),
  }));
  ipcMain.handle("browser:download-action", (_e, p: { downloadId: string; action: "open" | "reveal" | "cancel" | "retry" }) =>
    executeServiceDownloadAction(service, String(p?.downloadId ?? ""), p?.action ?? "reveal"),
  );

  return service;
}

export async function dispatchBrowserToolAction(actionName: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const service = getBrowserService();
  if (!service) {
    throw new Error("NinIDE BrowserService is not initialized in Main process");
  }
  const str = (k: string) => (typeof params[k] === "string" ? String(params[k]) : undefined);
  const num = (k: string) => (typeof params[k] === "number" ? Number(params[k]) : undefined);
  const bool = (k: string) => (typeof params[k] === "boolean" ? Boolean(params[k]) : undefined);

  switch (actionName) {
    case "browser_navigate": return browserNavigate(service, { url: str("url") ?? "", tabId: str("tabId") });
    case "browser_go_back": return browserGoBack(service, { tabId: str("tabId") });
    case "browser_go_forward": return browserGoForward(service, { tabId: str("tabId") });
    case "browser_reload": return browserReload(service, { tabId: str("tabId"), ignoreCache: bool("ignoreCache") });
    case "browser_new_tab": return browserNewTab(service, { url: str("url"), profile: str("profile") as BrowserProfileKind | undefined, activate: bool("activate") });
    case "browser_switch_tab": return browserSwitchTab(service, { tabId: str("tabId") ?? "" });
    case "browser_close_tab": return browserCloseTab(service, { tabId: str("tabId") });
    case "browser_get_tabs": return browserGetTabs(service);
    case "browser_get_snapshot": return browserGetSnapshot(service, { tabId: str("tabId") });
    case "browser_get_dom": return browserGetDom(service, { tabId: str("tabId"), selector: str("selector"), maxLength: num("maxLength") });
    case "browser_get_accessibility_tree": return browserGetAccessibilityTree(service, { tabId: str("tabId"), maxNodes: num("maxNodes") });
    case "browser_click": return browserClick(service, { selector: str("selector"), x: num("x"), y: num("y"), button: str("button") as "left" | "right" | "middle" | undefined, tabId: str("tabId") });
    case "browser_type": return browserType(service, { text: str("text") ?? "", selector: str("selector"), clear: bool("clear"), submit: bool("submit"), tabId: str("tabId") });
    case "browser_fill": return browserFill(service, { selector: str("selector") ?? "", value: str("value") ?? "", submit: bool("submit"), tabId: str("tabId") });
    case "browser_select": return browserSelect(service, { selector: str("selector") ?? "", value: str("value"), label: str("label"), tabId: str("tabId") });
    case "browser_press_key": return browserPressKey(service, { key: str("key") ?? "", selector: str("selector"), tabId: str("tabId") });
    case "browser_scroll": return browserScroll(service, { deltaX: num("deltaX"), deltaY: num("deltaY"), selector: str("selector"), tabId: str("tabId") });
    case "browser_screenshot": return browserScreenshot(service, { fullPage: bool("fullPage"), savePath: str("savePath"), tabId: str("tabId") });
    case "browser_get_element_info": return browserGetElementInfo(service, { selector: str("selector"), x: num("x"), y: num("y"), tabId: str("tabId") });
    case "browser_get_links": return browserGetLinks(service, { tabId: str("tabId"), limit: num("limit") });
    case "browser_get_forms": return browserGetForms(service, { tabId: str("tabId") });
    case "browser_get_page_metadata": return browserGetPageMetadata(service, { tabId: str("tabId") });
    case "browser_get_network": return browserGetNetwork(service, { tabId: str("tabId"), limit: num("limit"), statusMin: num("statusMin"), failedOnly: bool("failedOnly") });
    case "browser_get_console": return browserGetConsole(service, { tabId: str("tabId"), level: str("level") as "log" | "info" | "warn" | "error" | "debug" | undefined, limit: num("limit") });
    case "browser_get_performance": return browserGetPerformance(service, { tabId: str("tabId") });
    case "browser_get_storage": return browserGetStorage(service, { kind: str("kind") as "local" | "session" | "both" | undefined, tabId: str("tabId") });
    case "browser_get_cookies": return browserGetCookies(service, { tabId: str("tabId") });
    case "browser_download": return browserDownload(service, { url: str("url") ?? "", tabId: str("tabId") });
    case "browser_find_in_page": return browserFindInPage(service, { query: str("query") ?? "", forward: bool("forward"), tabId: str("tabId") });
    case "browser_execute_script": return browserExecuteScript(service, { script: str("script") ?? "", tabId: str("tabId") });
    case "browser_wait_for_navigation": return browserWaitForNavigation(service, { timeoutMs: num("timeoutMs"), selector: str("selector"), tabId: str("tabId") });
    case "browser_get_page_errors": return browserGetPageErrors(service, { tabId: str("tabId") });
    case "browser_hover": return browserHover(service, { selector: str("selector"), x: num("x"), y: num("y"), tabId: str("tabId") });
    case "browser_drag": return browserDrag(service, { fromSelector: str("fromSelector"), fromX: num("fromX"), fromY: num("fromY"), toSelector: str("toSelector"), toX: num("toX"), toY: num("toY"), tabId: str("tabId") });
    case "browser_upload_file": return browserUploadFile(service, { selector: str("selector") ?? "", filePaths: Array.isArray(params.filePaths) ? params.filePaths.map(String) : [], tabId: str("tabId") });
    case "browser_set_viewport": return browserSetViewport(service, { preset: str("preset"), width: num("width"), height: num("height"), deviceScaleFactor: num("deviceScaleFactor"), mobile: bool("mobile"), hasTouch: bool("hasTouch"), colorScheme: str("colorScheme") as BrowserColorScheme | undefined, userAgent: str("userAgent"), rotate: bool("rotate"), reset: bool("reset"), tabId: str("tabId") });
    case "browser_set_network_conditions": return browserSetNetworkConditions(service, { preset: str("preset") as BrowserNetworkConditionPreset | undefined, latencyMs: num("latencyMs"), downloadKbps: num("downloadKbps"), uploadKbps: num("uploadKbps"), tabId: str("tabId") });
    case "browser_get_response_body": return browserGetResponseBody(service, { requestId: str("requestId") ?? "", tabId: str("tabId") });
    case "browser_get_styles": return browserGetStyles(service, { selector: str("selector"), x: num("x"), y: num("y"), tabId: str("tabId") });
    case "browser_highlight_element": return browserHighlightElement(service, { selector: str("selector"), x: num("x"), y: num("y"), durationMs: num("durationMs"), tabId: str("tabId") });
    case "browser_set_storage": return browserSetStorage(service, { kind: (str("kind") === "session" ? "session" : "local"), action: (str("action") as "set" | "remove" | "clear") ?? "set", key: str("key"), value: str("value"), tabId: str("tabId") });
    case "browser_clear_site_data": return browserClearSiteData(service, { origin: str("origin"), tabId: str("tabId") });
    case "browser_wait_for_response": return browserWaitForResponse(service, { urlPattern: str("urlPattern") ?? "", status: num("status"), timeoutMs: num("timeoutMs"), tabId: str("tabId") });
    case "browser_open_devtools": return browserOpenDevtools(service, { open: bool("open"), tabId: str("tabId") });
    case "browser_review_audit": return browserReviewAudit(service, { tabId: str("tabId") });
    case "browser_get_page_source": return browserGetPageSource(service, { maxLength: num("maxLength"), tabId: str("tabId") });
    case "browser_list_page_resources": return browserListPageResources(service, { tabId: str("tabId") });
    case "browser_get_resource_content": return browserGetResourceContent(service, { url: str("url") ?? "", maxLength: num("maxLength"), tabId: str("tabId") });
    default:
      throw new Error(`Unsupported browser tool action: ${actionName}`);
  }
}
