/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain, type BrowserWindow } from "electron";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { agentHome } from "@app/storage";
import { installMainPlatformHandlers } from "../agentSlot/workerBridge";
import { assertMainFrameSender, assertPlainRecordOrUndefined } from "../ipc/senderValidation";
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

const VALID_BROWSER_PROFILES = new Set<BrowserProfileKind>(["user", "agent", "ephemeral"]);
const VALID_STORAGE_KINDS = new Set(["local", "session"]);
const VALID_STORAGE_ACTIONS = new Set(["set", "remove", "clear"]);
const VALID_DOWNLOAD_ACTIONS = new Set(["open", "reveal", "cancel", "retry"]);

function requireNonEmptyStr(val: unknown, label: string, maxLen = 4096): string {
  if (typeof val !== "string" || !val.trim()) {
    throw new Error(`Invalid ${label}: expected non-empty string`);
  }
  if (val.length > maxLen) {
    throw new Error(`Invalid ${label}: exceeds maximum length`);
  }
  return val;
}

function optionalStr(val: unknown, label: string, maxLen = 4096): string | undefined {
  if (val === undefined || val === null) return undefined;
  if (typeof val !== "string" || val.length > maxLen) {
    throw new Error(`Invalid ${label}: expected string`);
  }
  return val;
}

function sanitizeScreenshotSavePath(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const savePath = requireNonEmptyStr(raw, "savePath", 512);
  if (isAbsolute(savePath)) {
    throw new Error("Invalid savePath: absolute paths are not allowed");
  }
  const baseDir = resolve(agentHome(), "browser", "screenshots");
  const target = resolve(baseDir, savePath);
  const rel = relative(baseDir, target);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error("Invalid savePath: path escapes screenshot directory");
  }
  return rel;
}

export function registerBrowserIpc(getWindow: () => BrowserWindow | null): BrowserService {
  const service = initBrowserService(getWindow);
  installMainPlatformHandlers({
    dispatchBrowserToolAction,
    getBrowserService,
  });
  if (registered) return service;
  registered = true;

  const registerBrowserHandler = <TResult = unknown>(
    channel: string,
    fn: (args: Record<string, unknown>) => TResult | Promise<TResult>,
  ): void => {
    ipcMain.handle(channel, (event, rawArgs: unknown) => {
      assertMainFrameSender(event, getWindow, channel);
      const args = assertPlainRecordOrUndefined(rawArgs, `${channel} payload`);
      return fn(args);
    });
  };

  registerBrowserHandler("browser:get-state", () => service.getStateSnapshot());
  registerBrowserHandler("browser:new-tab", (p) =>
    service.createTab({
      url: optionalStr(p.url, "url", 8192),
      profile: p.profile !== undefined ? (VALID_BROWSER_PROFILES.has(p.profile as BrowserProfileKind) ? (p.profile as BrowserProfileKind) : (() => { throw new Error("Invalid browser profile"); })()) : undefined,
      activate: p.activate === undefined ? undefined : Boolean(p.activate),
    }),
  );
  registerBrowserHandler("browser:switch-tab", (p) => ({ ok: service.switchTab(requireNonEmptyStr(p.tabId, "tabId")) }));
  registerBrowserHandler("browser:close-tab", (p) => ({ ok: service.closeTab(requireNonEmptyStr(p.tabId, "tabId")) }));
  registerBrowserHandler("browser:duplicate-tab", (p) => service.duplicateTab(optionalStr(p.tabId, "tabId")));
  registerBrowserHandler("browser:navigate", (p) =>
    service.navigate(requireNonEmptyStr(p.url, "url", 8192), optionalStr(p.tabId, "tabId"), false),
  );
  registerBrowserHandler("browser:go-back", (p) => ({ ok: service.goBack(optionalStr(p.tabId, "tabId")) }));
  registerBrowserHandler("browser:go-forward", (p) => ({ ok: service.goForward(optionalStr(p.tabId, "tabId")) }));
  registerBrowserHandler("browser:reload", (p) => ({
    ok: service.reload(optionalStr(p.tabId, "tabId"), Boolean(p.ignoreCache)),
  }));
  registerBrowserHandler("browser:stop-load", (p) => ({ ok: service.stopLoading(optionalStr(p.tabId, "tabId")) }));
  registerBrowserHandler("browser:set-zoom", (p) => {
    const zoom = Number(p.zoomFactor ?? 1);
    if (!Number.isFinite(zoom) || zoom < 0.25 || zoom > 5) {
      throw new Error("Invalid zoomFactor: expected finite number between 0.25 and 5");
    }
    return { zoomFactor: service.setZoom(zoom, optionalStr(p.tabId, "tabId")) };
  });
  registerBrowserHandler("browser:set-bounds", (p) => {
    const bounds = p.bounds as BrowserViewportBounds | undefined;
    if (bounds) {
      if (
        typeof bounds !== "object" ||
        !Number.isFinite(bounds.x) ||
        !Number.isFinite(bounds.y) ||
        !Number.isFinite(bounds.width) ||
        !Number.isFinite(bounds.height)
      ) {
        throw new Error("Invalid bounds: expected finite x, y, width, height");
      }
      service.setViewportBounds(bounds, Boolean(p.visible));
    }
    return { ok: true };
  });
  registerBrowserHandler("browser:set-overlay-hidden", (p) =>
    service.setOverlayHidden(Boolean(p.hidden)),
  );
  registerBrowserHandler("browser:toggle-detached", (p) => ({
    detached: service.toggleDetached(p.detached === undefined ? undefined : Boolean(p.detached)),
  }));
  registerBrowserHandler("browser:find-in-page", (p) => {
    service.findInPage(String(p.query ?? ""), p.forward !== false, Boolean(p.findNext), optionalStr(p.tabId, "tabId"));
    return { ok: true };
  });
  registerBrowserHandler("browser:stop-find", (p) => {
    service.stopFindInPage(optionalStr(p.tabId, "tabId"));
    return { ok: true };
  });
  registerBrowserHandler("browser:bookmark-add", (p) => ({
    bookmarks: service.addBookmark(requireNonEmptyStr(p.url, "url", 8192), optionalStr(p.title, "title", 512)),
  }));
  registerBrowserHandler("browser:bookmark-remove", (p) => ({
    bookmarks: service.removeBookmark(requireNonEmptyStr(p.idOrUrl, "idOrUrl", 8192)),
  }));
  registerBrowserHandler("browser:clear-history", () => {
    service.clearHistory();
    return { ok: true };
  });
  registerBrowserHandler("browser:clear-profile", async (p) => {
    const profile = (p.profile ?? "user") as BrowserProfileKind;
    if (!VALID_BROWSER_PROFILES.has(profile)) {
      throw new Error("Invalid browser profile");
    }
    await service.clearProfile(profile);
    return { ok: true };
  });
  registerBrowserHandler("browser:update-settings", (p) =>
    service.updateSettings((p.settings && typeof p.settings === "object" && !Array.isArray(p.settings) ? p.settings : {}) as Partial<BrowserSettings>),
  );
  registerBrowserHandler("browser:open-external", (p) => ({ ok: service.openExternal(optionalStr(p.url, "url", 8192)) }));
  registerBrowserHandler("browser:get-telemetry", (p) => {
    const tid = optionalStr(p.tabId, "tabId") ?? service.getStateSnapshot().activeTabId ?? "";
    return {
      tabId: tid,
      console: service.cdp.getConsole(tid),
      network: service.cdp.getNetwork(tid),
      errors: service.cdp.getPageErrors(tid),
    };
  });
  registerBrowserHandler("browser:clear-telemetry", (p) => {
    const tid = optionalStr(p.tabId, "tabId") ?? service.getStateSnapshot().activeTabId ?? "";
    if (tid) service.cdp.clearTabTelemetry(tid);
    return { ok: true };
  });
  registerBrowserHandler("browser:stop-agent", () => {
    service.stopAgent();
    return { ok: true };
  });
  registerBrowserHandler("browser:resolve-confirm", (p) => {
    const requestId = requireNonEmptyStr(p.requestId, "requestId");
    const rawDecision = p.decision && typeof p.decision === "object" && !Array.isArray(p.decision)
      ? (p.decision as BrowserConfirmationDecision)
      : { approved: false };
    return {
      ok: service.resolveConfirmation(requestId, {
        approved: Boolean(rawDecision.approved),
        rememberOrigin: rawDecision.rememberOrigin === undefined ? undefined : Boolean(rawDecision.rememberOrigin),
      }),
    };
  });
  registerBrowserHandler("browser:toggle-devtools", (p) => ({
    devToolsOpen: toggleServiceDevTools(service, p.open === undefined ? undefined : Boolean(p.open), optionalStr(p.tabId, "tabId")),
  }));
  registerBrowserHandler("browser:set-inspect-mode", async (p) => ({
    inspectMode: await setServiceInspectMode(service, p.enabled === undefined ? undefined : Boolean(p.enabled), optionalStr(p.tabId, "tabId")),
  }));
  registerBrowserHandler("browser:inspect-element", (p) =>
    inspectServiceElementAt(
      service,
      optionalStr(p.tabId, "tabId"),
      p as { selector?: string; x?: number; y?: number; backendNodeId?: number },
      Boolean(p.openDrawer),
    ),
  );
  registerBrowserHandler("browser:highlight-element", (p) =>
    highlightServiceElement(
      service,
      p as { selector?: string; durationMs?: number },
      optionalStr(p.tabId, "tabId"),
    ),
  );
  registerBrowserHandler("browser:set-emulation", (p) =>
    setServiceEmulation(
      service,
      (p.patch && typeof p.patch === "object" && !Array.isArray(p.patch) ? p.patch : {}) as BrowserEmulationPatch,
      optionalStr(p.tabId, "tabId"),
    ),
  );
  registerBrowserHandler("browser:capture-screenshot", (p) => {
    const tabId = optionalStr(p.tabId, "tabId");
    const savePath = sanitizeScreenshotSavePath(p.savePath);
    const tab = service.requireTab(tabId);
    return captureTabScreenshotCdp(service.cdp, tab.state.tabId, tab.view.webContents, {
      fullPage: Boolean(p.fullPage),
      ...(savePath ? { savePath } : {}),
    });
  });
  registerBrowserHandler("browser:get-response-body", (p) =>
    getServiceResponseBody(service, requireNonEmptyStr(p.requestId, "requestId"), optionalStr(p.tabId, "tabId")),
  );
  registerBrowserHandler("browser:eval-console", (p) =>
    evalServiceConsole(service, requireNonEmptyStr(p.expression, "expression", 32_768), optionalStr(p.tabId, "tabId")),
  );
  registerBrowserHandler("browser:get-application-data", async (p) => {
    const tab = service.requireTab(optionalStr(p.tabId, "tabId"));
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
  registerBrowserHandler("browser:mutate-storage", (p) => {
    const kind = requireNonEmptyStr(p.kind, "kind");
    const action = requireNonEmptyStr(p.action, "action");
    if (!VALID_STORAGE_KINDS.has(kind)) throw new Error("Invalid storage kind");
    if (!VALID_STORAGE_ACTIONS.has(action)) throw new Error("Invalid storage action");
    return mutateServiceStorage(
      service,
      {
        kind: kind as "local" | "session",
        action: action as "set" | "remove" | "clear",
        key: optionalStr(p.key, "key", 1024),
        value: optionalStr(p.value, "value", 65_536),
      },
      optionalStr(p.tabId, "tabId"),
    );
  });
  registerBrowserHandler("browser:delete-cookie", (p) =>
    deleteServiceCookie(service, requireNonEmptyStr(p.name, "cookie name", 512), optionalStr(p.url, "url", 8192), optionalStr(p.tabId, "tabId")),
  );
  registerBrowserHandler("browser:clear-origin-data", (p) =>
    clearServiceOriginData(service, optionalStr(p.origin, "origin", 1024), optionalStr(p.tabId, "tabId")),
  );
  registerBrowserHandler("browser:run-review-audit", (p) =>
    runServiceReviewAudit(service, optionalStr(p.tabId, "tabId")),
  );
  registerBrowserHandler("browser:toggle-mute", (p) => ({
    muted: toggleServiceMuteTab(service, optionalStr(p.tabId, "tabId")),
  }));
  registerBrowserHandler("browser:toggle-pin", (p) => ({
    pinned: toggleServicePinTab(service, optionalStr(p.tabId, "tabId")),
  }));
  registerBrowserHandler("browser:show-tab-menu", (p) => ({
    ok: showServiceTabContextMenu(service, requireNonEmptyStr(p.tabId, "tabId")),
  }));
  registerBrowserHandler("browser:download-action", (p) => {
    const downloadId = requireNonEmptyStr(p.downloadId, "downloadId");
    const action = requireNonEmptyStr(p.action, "action");
    if (!VALID_DOWNLOAD_ACTIONS.has(action)) throw new Error("Invalid download action");
    return executeServiceDownloadAction(service, downloadId, action as "open" | "reveal" | "cancel" | "retry");
  });

  return service;
}

export async function dispatchBrowserToolAction(actionName: string, params: Record<string, unknown>): Promise<Record<string, unknown>> {
  const service = getBrowserService();
  if (!service) {
    throw new Error("App BrowserService is not initialized in Main process");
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
