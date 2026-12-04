/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type BrowserProfileKind = "user" | "agent" | "ephemeral";

export type BrowserSearchEngine = "duckduckgo" | "google" | "bing";

export interface BrowserViewportBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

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
  createdAt: number;
  updatedAt: number;
}

export interface BrowserConsoleEntry {
  id: string;
  tabId: string;
  level: "log" | "info" | "warn" | "error" | "debug";
  text: string;
  source?: string;
  line?: number;
  timestamp: string;
}

export interface BrowserPageError {
  id: string;
  tabId: string;
  message: string;
  stack?: string;
  url?: string;
  line?: number;
  column?: number;
  timestamp: string;
}

export interface BrowserNetworkEntry {
  requestId: string;
  tabId: string;
  url: string;
  method: string;
  resourceType?: string;
  status?: number;
  statusText?: string;
  failedReason?: string;
  mimeType?: string;
  requestHeaders?: Record<string, string>;
  responseHeaders?: Record<string, string>;
  redirectChain?: string[];
  startTime: number;
  durationMs?: number;
  encodedDataLength?: number;
  timestamp: string;
}

export interface BrowserDownloadEntry {
  id: string;
  tabId: string;
  url: string;
  filename: string;
  savePath: string;
  mimeType: string;
  receivedBytes: number;
  totalBytes: number;
  state: "progressing" | "completed" | "cancelled" | "interrupted";
  startedAt: string;
  completedAt?: string;
}

export interface BrowserBookmark {
  id: string;
  url: string;
  title: string;
  createdAt: string;
}

export interface BrowserHistoryEntry {
  id: string;
  url: string;
  title: string;
  profile: BrowserProfileKind;
  visitedAt: string;
}

export interface BrowserSettings {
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

export interface BrowserAgentStep {
  id: string;
  tool: string;
  label: string;
  status: "running" | "completed" | "paused" | "error";
  timestamp: string;
}

export interface BrowserAgentState {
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
  steps: BrowserAgentStep[];
}

export interface BrowserFindState {
  tabId: string;
  query: string;
  activeMatchOrdinal: number;
  matches: number;
}

export interface BrowserConfirmationRequest {
  requestId: string;
  kind: "download" | "upload" | "sensitive_form" | "origin" | "script";
  title: string;
  message: string;
  origin: string;
  details?: string;
}

export interface BrowserStateSnapshot {
  tabs: BrowserTabState[];
  activeTabId: string | null;
  detached: boolean;
  attachedVisible: boolean;
  agent: BrowserAgentState;
  bookmarks: BrowserBookmark[];
  history: BrowserHistoryEntry[];
  downloads: BrowserDownloadEntry[];
  settings: BrowserSettings;
  find: BrowserFindState | null;
}

export interface BrowserSnapshotElement {
  index: number;
  tag: string;
  role: string;
  text: string;
  selector: string;
  ariaLabel?: string;
  href?: string;
  type?: string;
  valuePreview?: string;
  disabled?: boolean;
  visible: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BrowserPageSnapshot {
  tabId: string;
  url: string;
  title: string;
  viewport: { width: number; height: number; scrollX: number; scrollY: number; scrollHeight: number };
  interactiveElements: BrowserSnapshotElement[];
  textExcerpt: string;
  blockerDetected?: string;
}

export interface BrowserConfirmationDecision {
  approved: boolean;
  rememberOrigin?: boolean;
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
