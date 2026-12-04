/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { shell, type BrowserWindow, type WebContents } from "electron";
import { randomUUID } from "node:crypto";
import { BrowserCdpBridge } from "./cdp";
import { clearProfileData } from "./profiles";
import { BrowserConfirmationGate, validateNavigationUrl } from "./security";
import {
  beginAgentStepState,
  completeAgentStepState,
  createInitialAgentState,
  endSubagentState,
  pauseAgentState,
  resumeAgentState,
  startSubagentState,
  updateAgentCursorState,
} from "./serviceAgent";
import { captureTabBackdropDataUrl, verifyAndLoadTabNavigation } from "./serviceNavigation";
import { provisionManagedServiceTab } from "./serviceTabs";
import { BrowserStorage } from "./storage";
import { handleServiceNodePicked } from "./tabOperations";
import { safeCloseWebContents, type ManagedBrowserTab } from "./tabRuntime";
import type {
  BrowserAgentState,
  BrowserBookmark,
  BrowserConfirmationDecision,
  BrowserConfirmationRequest,
  BrowserDownloadEntry,
  BrowserFindState,
  BrowserHistoryEntry,
  BrowserProfileKind,
  BrowserSettings,
  BrowserStateSnapshot,
  BrowserTabState,
  BrowserViewportBounds,
} from "./types";
import { BrowserViewManager } from "./viewManager";

export class BrowserService {
  readonly cdp = new BrowserCdpBridge();
  readonly confirmationGate = new BrowserConfirmationGate();
  private readonly storage: BrowserStorage;
  private readonly viewManager: BrowserViewManager;
  private readonly tabs = new Map<string, ManagedBrowserTab>();
  private readonly tabIdByWebContentsId = new Map<number, string>();
  private readonly sessionAllowedOrigins = new Set<string>();

  private activeTabId: string | null = null;
  private bookmarks: BrowserBookmark[] = [];
  private history: BrowserHistoryEntry[] = [];
  private downloads: BrowserDownloadEntry[] = [];
  private settings: BrowserSettings;
  private findState: BrowserFindState | null = null;
  private activeRunAbort: AbortController | null = null;
  private resumeWaiters: Array<() => void> = [];
  private subagentSessionActive = false;
  private lastOverlayBackdrop: string | undefined;
  private agentState: BrowserAgentState = createInitialAgentState();

  constructor(private readonly getMainWindow: () => BrowserWindow | null, storageDir?: string) {
    this.storage = new BrowserStorage(storageDir);
    const loaded = this.storage.loadAll();
    this.bookmarks = loaded.bookmarks;
    this.history = loaded.history;
    this.settings = loaded.settings;
    this.viewManager = new BrowserViewManager(getMainWindow, () => this.stopAgent());
    this.cdp.setOnInspectNodeRequested((tid, backendNodeId) => {
      void handleServiceNodePicked(this, tid, backendNodeId).catch(() => {});
    });
  }

  private emitToRenderer(channel: string, payload: unknown): boolean {
    const win = this.getMainWindow();
    if (!win || win.isDestroyed()) return false;
    try {
      win.webContents.send(channel, payload);
      return true;
    } catch {
      return false;
    }
  }

  private broadcastState(): void {
    this.emitToRenderer("browser://state", this.getStateSnapshot());
  }

  private broadcastAgent(): void {
    this.emitToRenderer("browser://agent-action", this.agentState);
    this.broadcastState();
  }

  getStateSnapshot(): BrowserStateSnapshot {
    return {
      tabs: Array.from(this.tabs.values()).map((t) => ({ ...t.state, active: t.state.tabId === this.activeTabId })),
      activeTabId: this.activeTabId,
      detached: this.viewManager.isDetached(),
      attachedVisible: this.viewManager.isAttachedVisible(),
      agent: { ...this.agentState, steps: [...this.agentState.steps] },
      bookmarks: [...this.bookmarks],
      history: [...this.history],
      downloads: [...this.downloads],
      settings: { ...this.settings },
      find: this.findState ? { ...this.findState } : null,
    };
  }

  getTab(tabId?: string): ManagedBrowserTab | null {
    const targetId = tabId || this.activeTabId;
    return targetId ? this.tabs.get(targetId) ?? null : null;
  }

  listTabs(): BrowserTabState[] {
    return Array.from(this.tabs.values()).map((t) => ({ ...t.state, active: t.state.tabId === this.activeTabId }));
  }

  async createTab(opts: { url?: string; profile?: BrowserProfileKind; activate?: boolean; pinnedAgent?: boolean } = {}): Promise<BrowserTabState> {
    const { tabId, managed, resolvedUrl } = await provisionManagedServiceTab(
      {
        service: this,
        getTabIdByWc: (wcId) => this.tabIdByWebContentsId.get(wcId) ?? "",
        onDownloadUpdate: (entry) => {
          const idx = this.downloads.findIndex((d) => d.id === entry.id);
          if (idx >= 0) this.downloads[idx] = entry;
          else this.downloads.unshift(entry);
          if (this.downloads.length > 100) this.downloads.pop();
          this.broadcastState();
        },
        onHistoryVisit: (url, title, tabProfile) => {
          if (tabProfile === "ephemeral") return;
          this.history.unshift({ id: randomUUID(), url, title, profile: tabProfile, visitedAt: new Date().toISOString() });
          if (this.history.length > 500) this.history.pop();
          this.storage.saveHistory(this.history);
          this.broadcastState();
        },
        onFindMatch: (foundTabId, query, activeMatchOrdinal, matches) => {
          this.findState = {
            tabId: foundTabId,
            query: query || this.findState?.query || "",
            activeMatchOrdinal,
            matches,
          };
          this.broadcastState();
        },
      },
      opts,
    );

    this.tabs.set(tabId, managed);
    this.tabIdByWebContentsId.set(managed.view.webContents.id, tabId);
    if (opts.activate !== false || !this.activeTabId) {
      this.activeTabId = tabId;
    }
    this.syncAttachedView();
    if (resolvedUrl !== "about:blank") {
      await managed.view.webContents.loadURL(resolvedUrl).catch(() => {});
    }
    this.broadcastState();
    return { ...managed.state, active: managed.state.tabId === this.activeTabId };
  }

  assertAgentTabAuthorized(tab: ManagedBrowserTab): void {
    if (tab.state.profile === "user") {
      throw new Error(
        `Tab ${tab.state.tabId} belongs to the isolated User profile. The Browser Sub-Agent may only operate inside dedicated agent/ephemeral tabs.`,
      );
    }
  }

  isViewportLockedForAgent(tabId?: string): boolean {
    if (!this.subagentSessionActive || !this.agentState.active || this.agentState.paused) {
      return false;
    }
    const tid = tabId ?? this.activeTabId;
    if (!tid) return false;
    if (this.agentState.tabId && this.agentState.tabId === tid) return true;
    return this.tabs.get(tid)?.state.profile === "agent";
  }

  async ensureActiveTab(opts: { forAgent?: boolean; requestedUrl?: string } = {}): Promise<ManagedBrowserTab> {
    if (opts.forAgent) {
      this.emitToRenderer("browser://open-request", { url: opts.requestedUrl ?? "", openSidebar: true, focusOnly: true });
    }
    const existing = this.getTab();
    if (existing && !existing.view.webContents.isDestroyed()) {
      if (opts.forAgent && existing.state.profile === "user" && !existing.userAuthorizedForAgent) {
        const agentTab = Array.from(this.tabs.values()).find((t) => t.state.profile === "agent" && !t.view.webContents.isDestroyed());
        if (agentTab) {
          this.switchTab(agentTab.state.tabId);
          return agentTab;
        }
        const created = await this.createTab({ url: opts.requestedUrl || "about:blank", profile: "agent", activate: true, pinnedAgent: true });
        return this.tabs.get(created.tabId)!;
      }
      return existing;
    }
    const profile: BrowserProfileKind = opts.forAgent ? "agent" : this.settings.defaultProfile;
    const created = await this.createTab({ url: opts.requestedUrl || "about:blank", profile, activate: true, pinnedAgent: opts.forAgent });
    return this.tabs.get(created.tabId)!;
  }

  switchTab(tabId: string): boolean {
    if (!this.tabs.has(tabId)) return false;
    this.activeTabId = tabId;
    this.findState = null;
    this.syncAttachedView();
    this.broadcastState();
    return true;
  }

  closeTab(tabId: string): boolean {
    const tab = this.tabs.get(tabId);
    if (!tab) return false;
    this.tabs.delete(tabId);
    this.tabIdByWebContentsId.delete(tab.view.webContents.id);
    this.cdp.dropTab(tabId);
    this.viewManager.removeViewEverywhere(tab.view);
    safeCloseWebContents(tab.view.webContents);
    if (this.activeTabId === tabId) {
      const remaining = Array.from(this.tabs.keys());
      this.activeTabId = remaining[remaining.length - 1] ?? null;
    }
    this.syncAttachedView();
    this.broadcastState();
    return true;
  }

  async duplicateTab(tabId?: string): Promise<BrowserTabState> {
    const tab = this.getTab(tabId);
    const url = tab?.view.webContents.getURL() || tab?.state.url || "about:blank";
    return this.createTab({ url, profile: tab?.state.profile ?? "user", activate: true });
  }

  async navigate(rawUrl: string, tabId?: string, fromAgent = false): Promise<BrowserTabState> {
    const valid = validateNavigationUrl(rawUrl, this.settings.searchEngine);
    if (!valid.ok) throw new Error(valid.error);
    const tab = tabId ? this.getTab(tabId) : await this.ensureActiveTab({ forAgent: fromAgent, requestedUrl: valid.url });
    if (!tab) throw new Error(`Tab not found: ${tabId}`);
    if (fromAgent) this.assertAgentTabAuthorized(tab);

    await verifyAndLoadTabNavigation({
      rawUrl: valid.url,
      tab,
      fromAgent,
      settings: this.settings,
      sessionAllowedOrigins: this.sessionAllowedOrigins,
      requestConfirmation: (req) => this.requestConfirmation(req),
      onPersistOrigin: (origin) => {
        this.settings.allowedOrigins = Array.from(new Set([...this.settings.allowedOrigins, origin]));
        this.storage.saveSettings(this.settings);
      },
      onBeforeAgentLoad: (url) => {
        this.emitToRenderer("browser://open-request", { url, openSidebar: true, focusOnly: true });
      },
    });
    this.broadcastState();
    return { ...tab.state, active: tab.state.tabId === this.activeTabId };
  }

  goBack(tabId?: string): boolean {
    const wc = this.getTab(tabId)?.view.webContents;
    if (!wc || !wc.navigationHistory.canGoBack()) return false;
    wc.navigationHistory.goBack();
    return true;
  }

  goForward(tabId?: string): boolean {
    const wc = this.getTab(tabId)?.view.webContents;
    if (!wc || !wc.navigationHistory.canGoForward()) return false;
    wc.navigationHistory.goForward();
    return true;
  }

  reload(tabId?: string, ignoreCache = false): boolean {
    const tab = this.getTab(tabId);
    if (!tab) return false;
    if (tab.state.crashed) {
      const { url, profile, tabId: id } = tab.state;
      this.closeTab(id);
      void this.createTab({ url: url || "about:blank", profile, activate: true });
      return true;
    }
    if (ignoreCache) tab.view.webContents.reloadIgnoringCache();
    else tab.view.webContents.reload();
    return true;
  }

  stopLoading(tabId?: string): boolean {
    const wc = this.getTab(tabId)?.view.webContents;
    if (!wc) return false;
    wc.stop();
    return true;
  }

  setZoom(zoomFactor: number, tabId?: string): number {
    const tab = this.getTab(tabId);
    if (!tab) return 1;
    const clamped = Math.min(3, Math.max(0.25, Number(zoomFactor.toFixed(2))));
    tab.view.webContents.setZoomFactor(clamped);
    tab.state.zoomFactor = clamped;
    this.broadcastState();
    return clamped;
  }

  findInPage(query: string, forward = true, findNext = false, tabId?: string): void {
    const tab = this.getTab(tabId);
    if (!tab) return;
    const trimmed = query.trim();
    if (!trimmed) {
      tab.view.webContents.stopFindInPage("clearSelection");
      this.findState = null;
      this.broadcastState();
      return;
    }
    this.findState = {
      tabId: tab.state.tabId,
      query: trimmed,
      activeMatchOrdinal: this.findState?.activeMatchOrdinal ?? 0,
      matches: this.findState?.matches ?? 0,
    };
    tab.view.webContents.findInPage(trimmed, { forward, findNext });
    this.broadcastState();
  }

  stopFindInPage(tabId?: string): void {
    const tab = this.getTab(tabId);
    if (tab && !tab.view.webContents.isDestroyed()) tab.view.webContents.stopFindInPage("clearSelection");
    this.findState = null;
    this.broadcastState();
  }

  setViewportBounds(bounds: BrowserViewportBounds, visible: boolean): void {
    this.viewManager.setDockedBounds(bounds, visible);
    this.syncAttachedView();
  }

  async setOverlayHidden(hidden: boolean): Promise<{ ok: boolean; backdropDataUrl?: string }> {
    if (!hidden) {
      this.lastOverlayBackdrop = undefined;
      this.viewManager.setOverlayHidden(false);
      this.syncAttachedView();
      return { ok: true };
    }
    if (!this.lastOverlayBackdrop && !this.viewManager.isDetached() && this.viewManager.isAttachedVisible()) {
      this.lastOverlayBackdrop = await captureTabBackdropDataUrl(this.getTab());
    }
    this.viewManager.setOverlayHidden(true);
    this.syncAttachedView();
    return { ok: true, ...(this.lastOverlayBackdrop ? { backdropDataUrl: this.lastOverlayBackdrop } : {}) };
  }

  toggleDetached(detached?: boolean): boolean {
    const next = detached ?? !this.viewManager.isDetached();
    if (next) {
      this.viewManager.openDetachedWindow(this.getTab()?.view ?? null, () => {
        this.syncAttachedView();
        this.broadcastState();
      });
    } else {
      this.viewManager.closeDetachedWindow();
      this.syncAttachedView();
    }
    this.broadcastState();
    return this.viewManager.isDetached();
  }

  addBookmark(url: string, title?: string): BrowserBookmark[] {
    const clean = validateNavigationUrl(url, this.settings.searchEngine);
    if (!clean.ok || clean.url === "about:blank") return this.bookmarks;
    const exists = this.bookmarks.find((b) => b.url === clean.url);
    if (exists) exists.title = title || exists.title;
    else this.bookmarks.unshift({ id: randomUUID(), url: clean.url, title: title || clean.url, createdAt: new Date().toISOString() });
    this.storage.saveBookmarks(this.bookmarks);
    this.broadcastState();
    return [...this.bookmarks];
  }

  removeBookmark(idOrUrl: string): BrowserBookmark[] {
    this.bookmarks = this.bookmarks.filter((b) => b.id !== idOrUrl && b.url !== idOrUrl);
    this.storage.saveBookmarks(this.bookmarks);
    this.broadcastState();
    return [...this.bookmarks];
  }

  clearHistory(): void {
    this.history = [];
    this.storage.saveHistory(this.history);
    this.broadcastState();
  }

  async clearProfile(profile: BrowserProfileKind): Promise<void> {
    await clearProfileData(profile);
    this.broadcastState();
  }

  updateSettings(patch: Partial<BrowserSettings>): BrowserSettings {
    this.settings = { ...this.settings, ...patch };
    this.storage.saveSettings(this.settings);
    this.broadcastState();
    return { ...this.settings };
  }

  getSettings(): BrowserSettings {
    return { ...this.settings };
  }

  openExternal(url?: string): boolean {
    const target = url || this.getTab()?.view.webContents.getURL() || "";
    if (!/^https?:\/\//i.test(target)) return false;
    void shell.openExternal(target);
    return true;
  }

  async requestConfirmation(req: Omit<BrowserConfirmationRequest, "requestId">): Promise<BrowserConfirmationDecision> {
    return this.confirmationGate.requestConfirmation((payload) => this.emitToRenderer("browser://confirm-request", payload), req);
  }

  resolveConfirmation(requestId: string, decision: BrowserConfirmationDecision): boolean {
    return this.confirmationGate.resolveRequest(requestId, decision);
  }

  beginAgentStep(tool: string, label: string, tabId?: string, coords?: { x: number; y: number; clickPulse?: number }): AbortSignal {
    if (!this.activeRunAbort || this.activeRunAbort.signal.aborted) {
      this.activeRunAbort = new AbortController();
    }
    this.agentState = beginAgentStepState(this.agentState, tool, label, tabId ?? this.activeTabId ?? undefined, coords);
    this.broadcastAgent();
    return this.activeRunAbort.signal;
  }

  updateAgentStepCursor(
    tool: string,
    label: string,
    tabId: string,
    coords: { x: number; y: number; clickPulse?: number; cursorLabel?: string; dragFromX?: number; dragFromY?: number },
  ): void {
    this.agentState = updateAgentCursorState(this.agentState, tool, label, tabId, coords);
    const zoom = this.getTab(tabId)?.state.zoomFactor ?? 1;
    this.viewManager.updateAgentCursor(
      this.subagentSessionActive && !this.agentState.paused
        ? {
            x: coords.x,
            y: coords.y,
            pulse: coords.clickPulse,
            label: coords.cursorLabel,
            dragFromX: coords.dragFromX,
            dragFromY: coords.dragFromY,
          }
        : null,
      zoom,
    );
    this.broadcastAgent();
  }

  completeAgentStep(tool: string, ok = true): void {
    this.agentState = completeAgentStepState(this.agentState, tool, ok);
    this.broadcastAgent();
  }

  async beginSubagentRun(label: string, requestedUrl?: string): Promise<{ signal: AbortSignal; tabId: string }> {
    const tab = await this.ensureActiveTab({ forAgent: true, requestedUrl });
    if (!this.activeRunAbort || this.activeRunAbort.signal.aborted) {
      this.activeRunAbort = new AbortController();
    }
    this.subagentSessionActive = true;
    this.agentState = startSubagentState(label, tab.state.tabId);
    this.syncAttachedView();
    this.broadcastAgent();
    return { signal: this.activeRunAbort.signal, tabId: tab.state.tabId };
  }

  finishSubagentRun(ok = true): void {
    this.subagentSessionActive = false;
    this.viewManager.forceHideLockOverlay();
    this.agentState = endSubagentState(this.agentState, ok ? "Completed" : "Failed");
    this.syncAttachedView();
    this.broadcastAgent();
  }

  pauseAgent(reason = "Paused on human gate"): void {
    this.agentState = pauseAgentState(this.agentState, reason);
    this.syncAttachedView();
    this.broadcastAgent();
  }

  resumeAgent(): void {
    this.agentState = resumeAgentState(this.agentState);
    for (const wake of this.resumeWaiters.splice(0)) wake();
    this.syncAttachedView();
    this.broadcastAgent();
  }

  stopAgent(): void {
    this.subagentSessionActive = false;
    this.viewManager.forceHideLockOverlay();
    this.activeRunAbort?.abort();
    this.activeRunAbort = null;
    this.agentState = endSubagentState(this.agentState, "Stopped");
    for (const wake of this.resumeWaiters.splice(0)) wake();
    this.syncAttachedView();
    this.broadcastAgent();
  }

  async waitIfPausedOrAborted(): Promise<void> {
    if (this.activeRunAbort?.signal.aborted) {
      throw new Error("Stopped by user from browser controls");
    }
    if (!this.agentState.paused) return;
    await new Promise<void>((resolve, reject) => {
      this.resumeWaiters.push(() => {
        if (this.activeRunAbort?.signal.aborted) reject(new Error("Stopped by user while paused"));
        else resolve();
      });
    });
  }

  getActiveWebContents(tabId?: string): WebContents | null {
    const tab = this.getTab(tabId);
    return !tab || tab.view.webContents.isDestroyed() ? null : tab.view.webContents;
  }

  private syncAttachedView(): void {
    const active = this.getTab()?.view ?? null;
    this.viewManager.setAgentLocked(this.isViewportLockedForAgent(this.activeTabId ?? undefined));
    this.viewManager.syncActiveView(active, () => this.broadcastState());
  }

  syncWindowLayout(): void {
    this.syncAttachedView();
  }

  requireTab(tabId?: string): ManagedBrowserTab {
    const tab = this.getTab(tabId);
    if (!tab || tab.view.webContents.isDestroyed()) {
      throw new Error(tabId ? `Browser tab not found: ${tabId}` : "No active browser tab");
    }
    return tab;
  }

  notifyStateChange(): void {
    this.broadcastState();
  }

  pushRendererEvent(channel: string, payload: unknown): boolean {
    return this.emitToRenderer(channel, payload);
  }

  disposeAll(): void {
    this.subagentSessionActive = false;
    this.confirmationGate.cancelAll();
    this.viewManager.dispose();
    for (const id of Array.from(this.tabs.keys())) this.closeTab(id);
  }
}

let singletonService: BrowserService | null = null;

export function initBrowserService(getMainWindow: () => BrowserWindow | null, storageDir?: string): BrowserService {
  if (!singletonService) singletonService = new BrowserService(getMainWindow, storageDir);
  return singletonService;
}

export function getBrowserService(): BrowserService | null {
  return singletonService;
}
