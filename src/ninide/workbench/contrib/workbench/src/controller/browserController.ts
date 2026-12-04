/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke } from "@ninide/platform/electron-api";
import { normalizePreviewUrl } from "@ninide/platform/browser-preview";

export type BrowserProfileKind = "user" | "agent" | "ephemeral";
export type BrowserSearchEngine = "duckduckgo" | "google" | "bing";
export type BrowserColorScheme = "auto" | "light" | "dark";
export type BrowserNetworkConditionPreset = "online" | "fast3g" | "slow3g" | "offline" | "custom";

export interface BrowserEmulationState {
  preset: string;
  width: number;
  height: number;
  deviceScaleFactor: number;
  mobile: boolean;
  hasTouch: boolean;
  colorScheme: BrowserColorScheme;
  networkPreset: BrowserNetworkConditionPreset;
  latencyMs?: number;
  downloadKbps?: number;
  uploadKbps?: number;
  userAgent?: string;
}

export interface BrowserViewportBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BrowserTabState {
  tabId: string;
  title: string;
  url: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  zoomFactor: number;
  profile: BrowserProfileKind;
  isSecure: boolean;
  crashed: boolean;
  errorMessage?: string;
  errorCode?: number;
  favicon?: string;
  active: boolean;
  pinned?: boolean;
  muted?: boolean;
  audible?: boolean;
  devToolsOpen?: boolean;
  inspectMode?: boolean;
  emulation?: BrowserEmulationState;
  pinnedAgent?: boolean;
  userAuthorizedForAgent?: boolean;
  updatedAt?: number;
}

export interface BrowserConsoleLogEntry {
  id: string;
  tabId?: string;
  level: "log" | "info" | "warn" | "error" | "debug";
  text?: string;
  message?: string;
  source?: string;
  line?: number;
  timestamp: string;
}

export interface BrowserNetworkLogEntry {
  requestId: string;
  url: string;
  method: string;
  resourceType?: string;
  status?: number;
  statusText?: string;
  failedReason?: string;
  mimeType?: string;
  requestHeaders?: Record<string, string>;
  responseHeaders?: Record<string, string>;
  durationMs?: number;
  encodedDataLength?: number;
  timestamp: string;
}

export interface BrowserInspectedElement {
  tabId: string;
  nodeId?: number;
  backendNodeId?: number;
  tagName: string;
  selector: string;
  textExcerpt: string;
  attributes: Record<string, string>;
  bounds: { x: number; y: number; width: number; height: number };
  boxModel?: {
    width: number;
    height: number;
    padding: string;
    margin: string;
    border: string;
  };
  computedStyle: Record<string, string>;
  matchedRules: Array<{
    selector: string;
    origin: string;
    properties: Array<{ name: string; value: string }>;
  }>;
  accessible?: { role?: string; name?: string };
  outerHtml: string;
}

export interface BrowserResponseBodyResult {
  requestId: string;
  tabId: string;
  body: string;
  base64Encoded: boolean;
  truncated: boolean;
  mimeType?: string;
}

export interface BrowserStorageEntry {
  key: string;
  value: string;
  redacted: boolean;
}

export interface BrowserCookieEntry {
  name: string;
  value: string;
  domain?: string;
  path?: string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: string;
}

export interface BrowserApplicationData {
  tabId: string;
  origin: string;
  localStorage: BrowserStorageEntry[];
  sessionStorage: BrowserStorageEntry[];
  cookies: BrowserCookieEntry[];
}

export interface BrowserReviewIssue {
  category: "runtime" | "network" | "layout" | "a11y" | "perf" | "seo";
  severity: "error" | "warn" | "info";
  title: string;
  detail: string;
  selector?: string;
}

export interface BrowserProjectReviewAudit {
  tabId: string;
  url: string;
  title: string;
  auditedAt: string;
  summary: {
    score: number;
    errorCount: number;
    failedRequestsCount: number;
    layoutIssueCount: number;
    a11yIssueCount: number;
    seoIssueCount: number;
    brokenAssetCount: number;
  };
  runtime: {
    pageErrors: number;
    consoleErrors: number;
    consoleWarnings: number;
    failedNetwork: number;
    httpErrors: Array<{ url: string; method: string; status?: number; failedReason?: string }>;
  };
  layout: {
    innerWidth: number;
    innerHeight: number;
    scrollWidth: number;
    scrollHeight: number;
    hasHorizontalOverflow: boolean;
    overflowOffenders: Array<{ selector: string; right: number; width: number }>;
    smallTapTargets: Array<{ selector: string; width: number; height: number }>;
    brokenImages: Array<{ src: string; alt?: string }>;
  };
  accessibility: {
    lang: string | null;
    missingAltImages: number;
    unlabeledInputs: number;
    unnamedButtons: number;
    duplicateIdCount: number;
    skippedHeadings: boolean;
  };
  performance: Record<string, unknown>;
  seo: Record<string, unknown>;
  issues: BrowserReviewIssue[];
}

export interface BrowserPageErrorEntry {
  id: string;
  message: string;
  url?: string;
  line?: number;
  timestamp: string;
}

export interface BrowserBookmarkEntry {
  id: string;
  url: string;
  title: string;
  createdAt: string;
}

export interface BrowserHistoryItem {
  id: string;
  url: string;
  title: string;
  profile: BrowserProfileKind;
  visitedAt: string;
}

export interface BrowserDownloadItem {
  id: string;
  filename: string;
  url: string;
  savePath: string;
  receivedBytes: number;
  totalBytes: number;
  state: "progressing" | "completed" | "cancelled" | "interrupted";
}

export interface BrowserSettingsState {
  homepage: string;
  searchEngine: BrowserSearchEngine;
  defaultProfile: BrowserProfileKind;
  strictOriginPrompt: boolean;
  confirmDownloads: boolean;
  confirmUploads: boolean;
  confirmSensitiveForms: boolean;
  allowedOrigins: string[];
  blockedOrigins: string[];
}

export interface BrowserAgentStepItem {
  id: string;
  tool: string;
  label: string;
  status: "running" | "completed" | "paused" | "error";
  timestamp: string;
}

export interface BrowserAgentRuntimeState {
  active: boolean;
  paused: boolean;
  userTakeover: boolean;
  status: string;
  action: string;
  tabId?: string;
  x?: number;
  y?: number;
  clickPulse?: number;
  pauseReason?: string;
  steps: BrowserAgentStepItem[];
}

export interface BrowserStateSnapshot {
  tabs: BrowserTabState[];
  activeTabId: string | null;
  detached: boolean;
  attachedVisible: boolean;
  agent: BrowserAgentRuntimeState;
  bookmarks: BrowserBookmarkEntry[];
  history: BrowserHistoryItem[];
  downloads: BrowserDownloadItem[];
  settings: BrowserSettingsState;
  find: { tabId: string; query: string; activeMatchOrdinal: number; matches: number } | null;
}

export interface BrowserConfirmRequest {
  requestId: string;
  kind: "download" | "upload" | "sensitive_form" | "origin" | "script";
  title: string;
  message: string;
  origin: string;
  details?: string;
}

export interface BrowserTelemetryBundle {
  tabId: string;
  console: BrowserConsoleLogEntry[];
  network: BrowserNetworkLogEntry[];
  errors: BrowserPageErrorEntry[];
}

export function resolveBrowserInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed === "about:blank") return trimmed;
  const direct = normalizePreviewUrl(trimmed);
  if (direct) return direct;
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/.*)?$/i.test(trimmed)) {
    return normalizePreviewUrl(`http://${trimmed}`) || "";
  }
  if (!/\s/.test(trimmed) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed)) {
    return normalizePreviewUrl(`https://${trimmed}`) || "";
  }
  return `https://duckduckgo.com/?q=${encodeURIComponent(trimmed)}`;
}

export function formatBrowserContextForAi(
  url: string,
  logs: readonly BrowserConsoleLogEntry[],
): string {
  const errorAndWarn = logs.filter((l) => l.level === "error" || l.level === "warn").slice(-15);
  const lines: string[] = [`[Browser Context: ${url || "about:blank"}]`];
  if (errorAndWarn.length > 0) {
    lines.push("Captured console issues:");
    for (const item of errorAndWarn) {
      const loc = item.source ? ` (${item.source}${item.line ? `:${item.line}` : ""})` : "";
      const text = item.text ?? item.message ?? "";
      lines.push(`- [${item.level.toUpperCase()}] ${text}${loc}`);
    }
  } else {
    lines.push("No runtime console errors recorded on this page.");
  }
  lines.push("\nPlease inspect this browser state and help debug or update the app.");
  return lines.join("\n");
}

export const browserRpc = {
  getState: () => invoke<BrowserStateSnapshot>("browser:get-state"),
  newTab: (opts?: { url?: string; profile?: BrowserProfileKind; activate?: boolean }) =>
    invoke<BrowserTabState>("browser:new-tab", opts),
  switchTab: (tabId: string) => invoke<{ ok: boolean }>("browser:switch-tab", { tabId }),
  closeTab: (tabId: string) => invoke<{ ok: boolean }>("browser:close-tab", { tabId }),
  duplicateTab: (tabId?: string) => invoke<BrowserTabState>("browser:duplicate-tab", { tabId }),
  navigate: (url: string, tabId?: string) => invoke<BrowserTabState>("browser:navigate", { url, tabId }),
  goBack: (tabId?: string) => invoke<{ ok: boolean }>("browser:go-back", { tabId }),
  goForward: (tabId?: string) => invoke<{ ok: boolean }>("browser:go-forward", { tabId }),
  reload: (tabId?: string, ignoreCache?: boolean) => invoke<{ ok: boolean }>("browser:reload", { tabId, ignoreCache }),
  stopLoad: (tabId?: string) => invoke<{ ok: boolean }>("browser:stop-load", { tabId }),
  setZoom: (zoomFactor: number, tabId?: string) => invoke<{ zoomFactor: number }>("browser:set-zoom", { zoomFactor, tabId }),
  setBounds: (bounds: BrowserViewportBounds, visible: boolean) =>
    invoke<{ ok: boolean }>("browser:set-bounds", { bounds, visible }),
  setOverlayHidden: (hidden: boolean) =>
    invoke<{ ok: boolean; backdropDataUrl?: string }>("browser:set-overlay-hidden", { hidden }),
  toggleDetached: (detached?: boolean) => invoke<{ detached: boolean }>("browser:toggle-detached", { detached }),
  findInPage: (query: string, forward = true, findNext = false, tabId?: string) =>
    invoke<{ ok: boolean }>("browser:find-in-page", { query, forward, findNext, tabId }),
  stopFind: (tabId?: string) => invoke<{ ok: boolean }>("browser:stop-find", { tabId }),
  addBookmark: (url: string, title?: string) => invoke("browser:bookmark-add", { url, title }),
  removeBookmark: (idOrUrl: string) => invoke("browser:bookmark-remove", { idOrUrl }),
  clearHistory: () => invoke("browser:clear-history"),
  clearProfile: (profile: BrowserProfileKind) => invoke("browser:clear-profile", { profile }),
  updateSettings: (settings: Partial<BrowserSettingsState>) =>
    invoke<BrowserSettingsState>("browser:update-settings", { settings }),
  openExternal: (url?: string) => invoke<{ ok: boolean }>("browser:open-external", { url }),
  getTelemetry: (tabId?: string) => invoke<BrowserTelemetryBundle>("browser:get-telemetry", { tabId }),
  clearTelemetry: (tabId?: string) => invoke("browser:clear-telemetry", { tabId }),
  stopAgent: () => invoke("browser:stop-agent"),
  resolveConfirm: (requestId: string, approved: boolean, rememberOrigin?: boolean) =>
    invoke("browser:resolve-confirm", { requestId, decision: { approved, rememberOrigin } }),
  toggleDevTools: (tabId?: string, open?: boolean) =>
    invoke<{ devToolsOpen: boolean }>("browser:toggle-devtools", { tabId, open }),
  setInspectMode: (enabled?: boolean, tabId?: string) =>
    invoke<{ inspectMode: boolean }>("browser:set-inspect-mode", { enabled, tabId }),
  inspectElement: (opts: { selector?: string; x?: number; y?: number; backendNodeId?: number; openDrawer?: boolean; tabId?: string }) =>
    invoke<BrowserInspectedElement>("browser:inspect-element", opts),
  highlightElement: (opts: { selector?: string; durationMs?: number; tabId?: string }) =>
    invoke<{ ok: boolean; nodeId: number }>("browser:highlight-element", opts),
  setEmulation: (patch: Partial<BrowserEmulationState> & { rotate?: boolean; reset?: boolean }, tabId?: string) =>
    invoke<BrowserEmulationState>("browser:set-emulation", { patch, tabId }),
  captureScreenshot: (opts?: { fullPage?: boolean; savePath?: string; tabId?: string }) =>
    invoke<{ ok: boolean; tabId: string; savedPath: string; bytes: number }>("browser:capture-screenshot", opts ?? {}),
  getResponseBody: (requestId: string, tabId?: string) =>
    invoke<BrowserResponseBodyResult>("browser:get-response-body", { requestId, tabId }),
  evalConsole: (expression: string, tabId?: string) =>
    invoke<{ ok: boolean; output: string; isError: boolean }>("browser:eval-console", { expression, tabId }),
  getApplicationData: (tabId?: string) =>
    invoke<BrowserApplicationData>("browser:get-application-data", { tabId }),
  mutateStorage: (opts: { kind: "local" | "session"; action: "set" | "remove" | "clear"; key?: string; value?: string; tabId?: string }) =>
    invoke<{ ok: boolean }>("browser:mutate-storage", opts),
  deleteCookie: (name: string, url?: string, tabId?: string) =>
    invoke<{ ok: boolean }>("browser:delete-cookie", { name, url, tabId }),
  clearOriginData: (origin?: string, tabId?: string) =>
    invoke<{ ok: boolean; origin: string }>("browser:clear-origin-data", { origin, tabId }),
  runReviewAudit: (tabId?: string) =>
    invoke<BrowserProjectReviewAudit>("browser:run-review-audit", { tabId }),
  toggleMute: (tabId?: string) => invoke<{ muted: boolean }>("browser:toggle-mute", { tabId }),
  togglePin: (tabId?: string) => invoke<{ pinned: boolean }>("browser:toggle-pin", { tabId }),
  showTabMenu: (tabId: string) => invoke<{ ok: boolean }>("browser:show-tab-menu", { tabId }),
  downloadAction: (downloadId: string, action: "open" | "reveal" | "cancel" | "retry") =>
    invoke<{ ok: boolean }>("browser:download-action", { downloadId, action }),
};
