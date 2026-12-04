/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Menu, shell, type WebContents } from "electron";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { agentHome } from "@ninide/storage";
import type { BrowserCdpBridge } from "./cdp";
import { applyTabEmulation, normalizeEmulationPatch, type BrowserEmulationPatch } from "./emulation";
import {
  clearOriginSiteDataCdp,
  evalConsoleRepl,
  getNetworkResponseBodySafe,
  highlightDomElement,
  inspectDomElement,
  mutateWebStorage,
  setOverlayInspectMode,
} from "./inspector";
import { cancelDownloadItem } from "./profiles";
import { runProjectReviewAudit } from "./reviewAudit";
import type { BrowserService } from "./service";
import type {
  BrowserDownloadEntry,
  BrowserEmulationState,
  BrowserInspectedElement,
  BrowserProjectReviewAudit,
  BrowserResponseBodyResult,
} from "./types";

export async function captureTabScreenshotCdp(
  cdp: BrowserCdpBridge,
  tabId: string,
  wc: WebContents,
  opts: { fullPage?: boolean; savePath?: string } = {},
): Promise<{ ok: boolean; tabId: string; savedPath: string; bytes: number }> {
  await cdp.attach(tabId, wc);
  const res = await cdp.sendCdp<{ data?: string }>(tabId, wc, "Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: Boolean(opts.fullPage),
  });
  const base64 = res.data ?? "";
  const outPath = opts.savePath
    ? isAbsolute(opts.savePath)
      ? resolve(opts.savePath)
      : resolve(agentHome(), "browser", "screenshots", opts.savePath)
    : resolve(agentHome(), "browser", "screenshots", `shot-${Date.now()}.png`);
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, Buffer.from(base64, "base64"));
  return { ok: true, tabId, savedPath: outPath, bytes: Math.round((base64.length * 3) / 4) };
}

export async function setServiceInspectMode(service: BrowserService, enabled?: boolean, tabId?: string): Promise<boolean> {
  const tab = service.requireTab(tabId);
  const next = enabled ?? !Boolean(tab.state.inspectMode);
  await setOverlayInspectMode(service.cdp, tab.state.tabId, tab.view.webContents, next);
  tab.state.inspectMode = next;
  service.notifyStateChange();
  return next;
}

export async function handleServiceNodePicked(service: BrowserService, tabId: string, backendNodeId: number): Promise<void> {
  const tab = service.getTab(tabId);
  if (!tab || tab.view.webContents.isDestroyed()) return;
  tab.state.inspectMode = false;
  await setOverlayInspectMode(service.cdp, tabId, tab.view.webContents, false).catch(() => {});
  service.notifyStateChange();
  await inspectServiceElementAt(service, tabId, { backendNodeId }, true);
}

export async function inspectServiceElementAt(
  service: BrowserService,
  tabId: string | undefined,
  opts: { selector?: string; nodeId?: number; backendNodeId?: number; x?: number; y?: number },
  openDrawer = false,
): Promise<BrowserInspectedElement> {
  const tab = service.requireTab(tabId);
  const detail = await inspectDomElement(service.cdp, tab.state.tabId, tab.view.webContents, opts);
  service.pushRendererEvent("browser://element-inspected", { detail, openDrawer });
  return detail;
}

export async function highlightServiceElement(
  service: BrowserService,
  opts: { selector?: string; nodeId?: number; backendNodeId?: number; x?: number; y?: number; durationMs?: number },
  tabId?: string,
): Promise<{ ok: boolean; nodeId: number }> {
  const tab = service.requireTab(tabId);
  return highlightDomElement(service.cdp, tab.state.tabId, tab.view.webContents, opts);
}

export function toggleServiceDevTools(service: BrowserService, open?: boolean, tabId?: string): boolean {
  const tab = service.getTab(tabId);
  if (!tab || tab.view.webContents.isDestroyed()) return false;
  const wc = tab.view.webContents;
  const shouldOpen = open ?? !wc.isDevToolsOpened();
  if (shouldOpen) wc.openDevTools({ mode: "detach" });
  else wc.closeDevTools();
  tab.state.devToolsOpen = wc.isDevToolsOpened();
  service.notifyStateChange();
  return tab.state.devToolsOpen;
}

export async function setServiceEmulation(
  service: BrowserService,
  patch: BrowserEmulationPatch,
  tabId?: string,
): Promise<BrowserEmulationState> {
  const tab = service.requireTab(tabId);
  const next = normalizeEmulationPatch(tab.state.emulation, patch);
  await applyTabEmulation(service.cdp, tab.state.tabId, tab.view.webContents, next);
  tab.state.emulation = next;
  service.notifyStateChange();
  return next;
}

export async function getServiceResponseBody(
  service: BrowserService,
  requestId: string,
  tabId?: string,
): Promise<BrowserResponseBodyResult> {
  const tab = service.requireTab(tabId);
  const entry = service.cdp.getNetwork(tab.state.tabId).find((n) => n.requestId === requestId);
  return getNetworkResponseBodySafe(service.cdp, tab.state.tabId, tab.view.webContents, requestId, entry?.mimeType);
}

export async function evalServiceConsole(
  service: BrowserService,
  expression: string,
  tabId?: string,
): Promise<{ ok: boolean; output: string; isError: boolean }> {
  const tab = service.requireTab(tabId);
  const res = await evalConsoleRepl(service.cdp, tab.state.tabId, tab.view.webContents, expression);
  service.notifyStateChange();
  return res;
}

export async function mutateServiceStorage(
  service: BrowserService,
  params: { kind: "local" | "session"; action: "set" | "remove" | "clear"; key?: string; value?: string },
  tabId?: string,
): Promise<{ ok: boolean; kind: "local" | "session"; action: string }> {
  const tab = service.requireTab(tabId);
  return mutateWebStorage(service.cdp, tab.state.tabId, tab.view.webContents, params);
}

export async function deleteServiceCookie(
  service: BrowserService,
  name: string,
  url?: string,
  tabId?: string,
): Promise<{ ok: boolean }> {
  const tab = service.requireTab(tabId);
  const targetUrl = url || tab.view.webContents.getURL();
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) return { ok: false };
  await tab.view.webContents.session.cookies.remove(targetUrl, name);
  return { ok: true };
}

export async function clearServiceOriginData(
  service: BrowserService,
  origin?: string,
  tabId?: string,
): Promise<{ ok: boolean; origin: string }> {
  const tab = service.requireTab(tabId);
  return clearOriginSiteDataCdp(service.cdp, tab.state.tabId, tab.view.webContents, origin);
}

export async function runServiceReviewAudit(service: BrowserService, tabId?: string): Promise<BrowserProjectReviewAudit> {
  const tab = service.requireTab(tabId);
  return runProjectReviewAudit(service.cdp, tab.state.tabId, tab.view.webContents);
}

export function toggleServiceMuteTab(service: BrowserService, tabId?: string): boolean {
  const tab = service.getTab(tabId);
  if (!tab || tab.view.webContents.isDestroyed()) return false;
  const next = !tab.view.webContents.isAudioMuted();
  tab.view.webContents.setAudioMuted(next);
  tab.state.muted = next;
  service.notifyStateChange();
  return next;
}

export function toggleServicePinTab(service: BrowserService, tabId?: string): boolean {
  const tab = service.getTab(tabId);
  if (!tab) return false;
  tab.state.pinned = !tab.state.pinned;
  service.notifyStateChange();
  return Boolean(tab.state.pinned);
}

export function closeOtherServiceTabs(service: BrowserService, keepTabId: string): number {
  let closed = 0;
  for (const t of service.listTabs()) {
    if (t.tabId === keepTabId || t.pinned) continue;
    if (service.closeTab(t.tabId)) closed += 1;
  }
  return closed;
}

export function showServiceTabContextMenu(service: BrowserService, tabId: string): boolean {
  const tab = service.getTab(tabId);
  if (!tab) return false;
  const menu = Menu.buildFromTemplate([
    { label: "New Tab", click: () => void service.createTab({ profile: tab.state.profile }) },
    { label: "Duplicate Tab", click: () => void service.duplicateTab(tabId) },
    { label: "Reload", click: () => service.reload(tabId, false) },
    { label: "Hard Reload", click: () => service.reload(tabId, true) },
    { type: "separator" },
    { label: tab.state.pinned ? "Unpin Tab" : "Pin Tab", click: () => toggleServicePinTab(service, tabId) },
    { label: tab.state.muted ? "Unmute Tab" : "Mute Tab", click: () => toggleServiceMuteTab(service, tabId) },
    { label: tab.state.devToolsOpen ? "Close DevTools" : "Open DevTools", click: () => toggleServiceDevTools(service, undefined, tabId) },
    { type: "separator" },
    { label: "Close Tab", enabled: !tab.state.pinned, click: () => service.closeTab(tabId) },
    { label: "Close Other Tabs", click: () => closeOtherServiceTabs(service, tabId) },
  ]);
  menu.popup();
  return true;
}

export function executeServiceDownloadAction(
  service: BrowserService,
  downloadId: string,
  action: "open" | "reveal" | "cancel" | "retry",
): { ok: boolean } {
  const entry: BrowserDownloadEntry | undefined = service.getStateSnapshot().downloads.find((d) => d.id === downloadId);
  if (!entry) return { ok: false };
  if (action === "open") {
    void shell.openPath(entry.savePath);
    return { ok: true };
  }
  if (action === "reveal") {
    shell.showItemInFolder(entry.savePath);
    return { ok: true };
  }
  if (action === "cancel") {
    return { ok: cancelDownloadItem(downloadId) };
  }
  const wc = service.getActiveWebContents(entry.tabId) ?? service.getActiveWebContents();
  if (!wc || !/^https?:\/\//i.test(entry.url)) return { ok: false };
  wc.downloadURL(entry.url);
  return { ok: true };
}
