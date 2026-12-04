/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { WebContents } from "electron";
import type { BrowserService } from "./service";
import type { BrowserProfileKind } from "./types";

export interface BrowserActionContext {
  service: BrowserService;
}

export async function runAgentAction<T>(
  service: BrowserService,
  toolName: string,
  label: string,
  tabId: string | undefined,
  work: (targetTabId: string, wc: WebContents) => Promise<T>,
  coords?: { x: number; y: number; clickPulse?: number },
): Promise<T> {
  await service.waitIfPausedOrAborted();
  service.beginAgentStep(toolName, label, tabId, coords);
  try {
    const tab = tabId ? service.getTab(tabId) : await service.ensureActiveTab({ forAgent: true });
    if (!tab || tab.view.webContents.isDestroyed()) {
      throw new Error(tabId ? `Browser tab not found: ${tabId}` : "No active browser tab available");
    }
    service.assertAgentTabAuthorized(tab);
    const result = await work(tab.state.tabId, tab.view.webContents);
    service.completeAgentStep(toolName, true);
    return result;
  } catch (err) {
    service.completeAgentStep(toolName, false);
    throw err;
  }
}

export async function browserNavigate(
  service: BrowserService,
  params: { url: string; tabId?: string },
): Promise<Record<string, unknown>> {
  await service.waitIfPausedOrAborted();
  service.beginAgentStep("browser_navigate", `Navigating to ${params.url}`, params.tabId);
  try {
    const tab = await service.navigate(params.url, params.tabId, true);
    service.completeAgentStep("browser_navigate", true);
    return { ok: true, tab };
  } catch (err) {
    service.completeAgentStep("browser_navigate", false);
    throw err;
  }
}

export async function browserGoBack(service: BrowserService, params: { tabId?: string }): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_go_back", "Going back", params.tabId, async (tid, wc) => {
    const ok = service.goBack(tid);
    return { ok, tabId: tid, url: wc.getURL(), title: wc.getTitle() };
  });
}

export async function browserGoForward(service: BrowserService, params: { tabId?: string }): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_go_forward", "Going forward", params.tabId, async (tid, wc) => {
    const ok = service.goForward(tid);
    return { ok, tabId: tid, url: wc.getURL(), title: wc.getTitle() };
  });
}

export async function browserReload(
  service: BrowserService,
  params: { tabId?: string; ignoreCache?: boolean },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_reload", "Reloading page", params.tabId, async (tid, wc) => {
    const ok = service.reload(tid, Boolean(params.ignoreCache));
    return { ok, tabId: tid, url: wc.getURL(), title: wc.getTitle() };
  });
}

export async function browserNewTab(
  service: BrowserService,
  params: { url?: string; profile?: BrowserProfileKind; activate?: boolean },
): Promise<Record<string, unknown>> {
  await service.waitIfPausedOrAborted();
  service.beginAgentStep("browser_new_tab", `Opening new tab ${params.url || "about:blank"}`);
  try {
    const targetProfile: BrowserProfileKind = params.profile === "ephemeral" ? "ephemeral" : "agent";
    if (params.profile === "user") {
      throw new Error("AI agent cannot open tabs directly in the isolated User profile; using 'agent' or 'ephemeral' is required.");
    }
    const tab = await service.createTab({
      url: params.url ?? "about:blank",
      profile: targetProfile,
      activate: params.activate !== false,
      pinnedAgent: targetProfile === "agent",
    });
    service.completeAgentStep("browser_new_tab", true);
    return { ok: true, tab };
  } catch (err) {
    service.completeAgentStep("browser_new_tab", false);
    throw err;
  }
}

export async function browserSwitchTab(service: BrowserService, params: { tabId: string }): Promise<Record<string, unknown>> {
  await service.waitIfPausedOrAborted();
  service.beginAgentStep("browser_switch_tab", `Switching to tab ${params.tabId}`, params.tabId);
  try {
    const existing = service.getTab(params.tabId);
    if (!existing) throw new Error(`Tab not found: ${params.tabId}`);
    service.assertAgentTabAuthorized(existing);
    const ok = service.switchTab(params.tabId);
    service.completeAgentStep("browser_switch_tab", ok);
    return { ok: true, tab: existing.state };
  } catch (err) {
    service.completeAgentStep("browser_switch_tab", false);
    throw err;
  }
}

export async function browserCloseTab(service: BrowserService, params: { tabId?: string }): Promise<Record<string, unknown>> {
  await service.waitIfPausedOrAborted();
  const targetId = params.tabId || service.getStateSnapshot().activeTabId || "";
  service.beginAgentStep("browser_close_tab", `Closing tab ${targetId}`, targetId);
  try {
    const existing = targetId ? service.getTab(targetId) : null;
    if (existing) service.assertAgentTabAuthorized(existing);
    const ok = targetId ? service.closeTab(targetId) : false;
    service.completeAgentStep("browser_close_tab", ok);
    return { ok, closedTabId: targetId, activeTabId: service.getStateSnapshot().activeTabId };
  } catch (err) {
    service.completeAgentStep("browser_close_tab", false);
    throw err;
  }
}

export async function browserGetTabs(service: BrowserService): Promise<Record<string, unknown>> {
  const snap = service.getStateSnapshot();
  return {
    ok: true,
    activeTabId: snap.activeTabId,
    count: snap.tabs.length,
    tabs: snap.tabs,
  };
}
