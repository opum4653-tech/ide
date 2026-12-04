/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { WebContents } from "electron";
import { runAgentAction } from "./automation";
import { extractOrigin } from "./security";
import type { BrowserService } from "./service";
import {
  clearServiceOriginData,
  getServiceResponseBody,
  highlightServiceElement,
  inspectServiceElementAt,
  mutateServiceStorage,
  runServiceReviewAudit,
  setServiceEmulation,
  toggleServiceDevTools,
} from "./tabOperations";
import { getPageSourceCdp, getResourceContentCdp, listPageResourcesCdp } from "./inspector";
import type { BrowserColorScheme, BrowserNetworkConditionPreset } from "./types";

async function resolveTargetCoords(
  service: BrowserService,
  tabId: string,
  wc: WebContents,
  selector?: string,
  x?: number,
  y?: number,
): Promise<{ x: number; y: number }> {
  if (typeof x === "number" && typeof y === "number") {
    return { x, y };
  }
  if (!selector) {
    throw new Error("Either 'selector' or numeric ('x', 'y') coordinates are required");
  }
  const rect = await service.cdp.evaluate<{ found: boolean; x: number; y: number }>(
    tabId,
    wc,
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return { found: false, x: 0, y: 0 };
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      return { found: true, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
    })()`,
  );
  if (!rect?.found) throw new Error(`Element not found for selector: ${selector}`);
  return { x: rect.x, y: rect.y };
}

export async function browserHover(
  service: BrowserService,
  params: { selector?: string; x?: number; y?: number; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_hover", `Hovering ${params.selector ?? `(${params.x}, ${params.y})`}`, params.tabId, async (tid, wc) => {
    const pos = await resolveTargetCoords(service, tid, wc, params.selector, params.x, params.y);
    service.updateAgentStepCursor("browser_hover", `Hovering (${pos.x}, ${pos.y})`, tid, {
      x: pos.x,
      y: pos.y,
      cursorLabel: "Hover",
    });
    await new Promise((r) => setTimeout(r, 70));
    await service.cdp.sendCdp(tid, wc, "Input.dispatchMouseEvent", { type: "mouseMoved", x: pos.x, y: pos.y, buttons: 0 });
    return { ok: true, tabId: tid, x: pos.x, y: pos.y };
  });
}

export async function browserDrag(
  service: BrowserService,
  params: { fromSelector?: string; fromX?: number; fromY?: number; toSelector?: string; toX?: number; toY?: number; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_drag", "Dragging element", params.tabId, async (tid, wc) => {
    const from = await resolveTargetCoords(service, tid, wc, params.fromSelector, params.fromX, params.fromY);
    const to = await resolveTargetCoords(service, tid, wc, params.toSelector, params.toX, params.toY);
    service.updateAgentStepCursor("browser_drag", `Dragging (${from.x},${from.y}) -> (${to.x},${to.y})`, tid, {
      x: to.x,
      y: to.y,
      clickPulse: Date.now(),
      cursorLabel: "Drag",
      dragFromX: from.x,
      dragFromY: from.y,
    });
    await service.cdp.sendCdp(tid, wc, "Input.dispatchMouseEvent", { type: "mouseMoved", x: from.x, y: from.y, buttons: 0 });
    await service.cdp.sendCdp(tid, wc, "Input.dispatchMouseEvent", { type: "mousePressed", x: from.x, y: from.y, button: "left", clickCount: 1, buttons: 1 });
    for (let i = 1; i <= 5; i++) {
      const ix = Math.round(from.x + ((to.x - from.x) * i) / 5);
      const iy = Math.round(from.y + ((to.y - from.y) * i) / 5);
      await service.cdp.sendCdp(tid, wc, "Input.dispatchMouseEvent", { type: "mouseMoved", x: ix, y: iy, buttons: 1 });
    }
    await service.cdp.sendCdp(tid, wc, "Input.dispatchMouseEvent", { type: "mouseReleased", x: to.x, y: to.y, button: "left", clickCount: 1, buttons: 0 });
    return { ok: true, tabId: tid, from, to };
  });
}

export async function browserUploadFile(
  service: BrowserService,
  params: { selector: string; filePaths: string[]; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_upload_file", `Uploading file(s) to ${params.selector}`, params.tabId, async (tid, wc) => {
    if (!params.selector) throw new Error("'selector' is required");
    const resolvedPaths = (Array.isArray(params.filePaths) ? params.filePaths : []).map((p) => resolve(String(p)));
    if (resolvedPaths.length === 0) throw new Error("'filePaths' must contain at least one path");
    for (const filePath of resolvedPaths) {
      if (!existsSync(filePath)) throw new Error(`Upload file does not exist: ${filePath}`);
    }
    if (service.getSettings().confirmUploads) {
      const dec = await service.requestConfirmation({
        kind: "upload",
        title: "Confirm Agent File Upload",
        message: `Allow agent to upload ${resolvedPaths.length} file(s) to "${params.selector}"?`,
        origin: extractOrigin(wc.getURL()),
        details: resolvedPaths.join(", "),
      });
      if (!dec.approved) throw new Error("User declined file upload");
    }
    await service.cdp.attach(tid, wc);
    await service.cdp.sendCdp(tid, wc, "DOM.enable");
    const doc = await service.cdp.sendCdp<{ root?: { nodeId?: number } }>(tid, wc, "DOM.getDocument", { depth: 1 });
    const node = doc.root?.nodeId
      ? await service.cdp.sendCdp<{ nodeId?: number }>(tid, wc, "DOM.querySelector", { nodeId: doc.root.nodeId, selector: params.selector })
      : {};
    if (!node.nodeId) throw new Error(`File input not found: ${params.selector}`);
    await service.cdp.sendCdp(tid, wc, "DOM.setFileInputFiles", { nodeId: node.nodeId, files: resolvedPaths });
    return { ok: true, tabId: tid, selector: params.selector, fileCount: resolvedPaths.length };
  });
}

export async function browserSetViewport(
  service: BrowserService,
  params: {
    preset?: string;
    width?: number;
    height?: number;
    deviceScaleFactor?: number;
    mobile?: boolean;
    hasTouch?: boolean;
    colorScheme?: BrowserColorScheme;
    userAgent?: string;
    rotate?: boolean;
    reset?: boolean;
    tabId?: string;
  },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_set_viewport", "Updating viewport emulation", params.tabId, async (tid) => {
    const emulation = await setServiceEmulation(service, params, tid);
    return { ok: true, tabId: tid, emulation };
  });
}

export async function browserSetNetworkConditions(
  service: BrowserService,
  params: { preset?: BrowserNetworkConditionPreset; latencyMs?: number; downloadKbps?: number; uploadKbps?: number; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_set_network_conditions", `Network emulation: ${params.preset ?? "custom"}`, params.tabId, async (tid) => {
    const emulation = await setServiceEmulation(
      service,
      {
        networkPreset: params.preset ?? "custom",
        latencyMs: params.latencyMs,
        downloadKbps: params.downloadKbps,
        uploadKbps: params.uploadKbps,
      },
      tid,
    );
    return { ok: true, tabId: tid, emulation };
  });
}

export async function browserGetResponseBody(
  service: BrowserService,
  params: { requestId: string; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_response_body", "Reading network response body", params.tabId, async (tid) => {
    const res = await getServiceResponseBody(service, params.requestId, tid);
    return { ok: true, ...res };
  });
}

export async function browserGetStyles(
  service: BrowserService,
  params: { selector?: string; x?: number; y?: number; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_styles", "Inspecting computed & matched styles", params.tabId, async (tid) => {
    const detail = await inspectServiceElementAt(service, tid, { selector: params.selector, x: params.x, y: params.y }, false);
    return { ok: true, ...detail };
  });
}

export async function browserHighlightElement(
  service: BrowserService,
  params: { selector?: string; x?: number; y?: number; durationMs?: number; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_highlight_element", "Highlighting DOM element", params.tabId, async (tid) => {
    const res = await highlightServiceElement(service, params, tid);
    return { ok: res.ok, tabId: tid, nodeId: res.nodeId };
  });
}

export async function browserSetStorage(
  service: BrowserService,
  params: { kind: "local" | "session"; action: "set" | "remove" | "clear"; key?: string; value?: string; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_set_storage", `Updating ${params.kind}Storage`, params.tabId, async (tid) => {
    const res = await mutateServiceStorage(service, params, tid);
    return { tabId: tid, ...res };
  });
}

export async function browserClearSiteData(
  service: BrowserService,
  params: { origin?: string; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_clear_site_data", "Clearing origin storage & cache", params.tabId, async (tid, wc) => {
    const tab = service.getTab(tid);
    if (tab?.state.profile === "user") {
      const dec = await service.requestConfirmation({
        kind: "origin",
        title: "Confirm Clearing User Tab Site Data",
        message: "Allow agent to clear cookies, storage, and cache for this origin?",
        origin: params.origin || extractOrigin(wc.getURL()),
      });
      if (!dec.approved) throw new Error("User declined clearing site data");
    }
    const res = await clearServiceOriginData(service, params.origin, tid);
    return { tabId: tid, ...res };
  });
}

export async function browserWaitForResponse(
  service: BrowserService,
  params: { urlPattern: string; status?: number; timeoutMs?: number; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_wait_for_response", `Waiting for response ${params.urlPattern}`, params.tabId, async (tid, wc) => {
    await service.cdp.attach(tid, wc);
    const timeoutMs = Math.min(30_000, Math.max(200, params.timeoutMs ?? 8_000));
    const deadline = Date.now() + timeoutMs;
    const pat = String(params.urlPattern ?? "").trim();
    if (!pat) throw new Error("'urlPattern' is required");
    while (Date.now() < deadline) {
      await service.waitIfPausedOrAborted();
      const match = service.cdp.getNetwork(tid).find((e) => {
        if (!e.url.includes(pat)) return false;
        if (typeof params.status === "number" && e.status !== params.status) return false;
        return typeof e.status === "number" || Boolean(e.failedReason);
      });
      if (match) {
        return { ok: true, tabId: tid, response: match };
      }
      await new Promise((r) => setTimeout(r, 120));
    }
    throw new Error(`Timed out waiting for network response matching "${pat}"`);
  });
}

export async function browserOpenDevtools(
  service: BrowserService,
  params: { open?: boolean; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_open_devtools", "Toggling Chromium DevTools", params.tabId, async (tid) => {
    const opened = toggleServiceDevTools(service, params.open, tid);
    return { ok: true, tabId: tid, devToolsOpen: opened };
  });
}

export async function browserReviewAudit(
  service: BrowserService,
  params: { tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_review_audit", "Running full project review audit", params.tabId, async (tid) => {
    const audit = await runServiceReviewAudit(service, tid);
    return { ok: true, ...audit };
  });
}

export async function browserGetPageSource(
  service: BrowserService,
  params: { maxLength?: number; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_page_source", "Reading rendered HTML source", params.tabId, async (tid, wc) => {
    return getPageSourceCdp(service.cdp, tid, wc, params.maxLength);
  });
}

export async function browserListPageResources(
  service: BrowserService,
  params: { tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_list_page_resources", "Listing loaded scripts, CSS & page resources", params.tabId, async (tid, wc) => {
    return listPageResourcesCdp(service.cdp, tid, wc);
  });
}

export async function browserGetResourceContent(
  service: BrowserService,
  params: { url: string; maxLength?: number; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_resource_content", `Reading source of ${params.url}`, params.tabId, async (tid, wc) => {
    return getResourceContentCdp(service.cdp, tid, wc, params.url, params.maxLength);
  });
}
