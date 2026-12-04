/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getPerformanceReport, getStorageReport } from "./cdpInspect";
import { redactCookieList } from "./redaction";
import { extractOrigin, validateNavigationUrl } from "./security";
import { runAgentAction } from "./automation";
import type { BrowserService } from "./service";

export async function browserGetNetwork(
  service: BrowserService,
  params: { tabId?: string; limit?: number; statusMin?: number; failedOnly?: boolean },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_network", "Reading network logs", params.tabId, async (tid, wc) => {
    await service.cdp.attach(tid, wc);
    let entries = service.cdp.getNetwork(tid);
    if (params.failedOnly) {
      entries = entries.filter((e) => Boolean(e.failedReason) || (typeof e.status === "number" && e.status >= 400));
    }
    if (typeof params.statusMin === "number") {
      entries = entries.filter((e) => typeof e.status === "number" && e.status >= params.statusMin!);
    }
    const limit = Math.min(200, Math.max(1, params.limit ?? 50));
    const slice = entries.slice(-limit);
    return { ok: true, tabId: tid, total: entries.length, count: slice.length, entries: slice };
  });
}

export async function browserGetConsole(
  service: BrowserService,
  params: { tabId?: string; level?: "log" | "info" | "warn" | "error" | "debug"; limit?: number },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_console", "Reading console logs", params.tabId, async (tid, wc) => {
    await service.cdp.attach(tid, wc);
    let entries = service.cdp.getConsole(tid);
    if (params.level) {
      entries = entries.filter((e) => e.level === params.level);
    }
    const limit = Math.min(200, Math.max(1, params.limit ?? 60));
    const slice = entries.slice(-limit);
    return { ok: true, tabId: tid, total: entries.length, count: slice.length, entries: slice };
  });
}

export async function browserGetPageErrors(
  service: BrowserService,
  params: { tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_page_errors", "Reading runtime page errors", params.tabId, async (tid, wc) => {
    await service.cdp.attach(tid, wc);
    const errors = service.cdp.getPageErrors(tid);
    return { ok: true, tabId: tid, count: errors.length, errors };
  });
}

export async function browserGetPerformance(
  service: BrowserService,
  params: { tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_performance", "Measuring performance metrics", params.tabId, async (tid, wc) => {
    const metrics = await getPerformanceReport(service.cdp, tid, wc);
    return { ok: true, tabId: tid, ...metrics };
  });
}

export async function browserGetStorage(
  service: BrowserService,
  params: { kind?: "local" | "session" | "both"; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_storage", "Reading redacted storage keys", params.tabId, async (tid, wc) => {
    const report = await getStorageReport(service.cdp, tid, wc, params.kind ?? "both");
    return { ok: true, tabId: tid, ...report };
  });
}

export async function browserGetCookies(
  service: BrowserService,
  params: { tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_cookies", "Reading redacted cookie metadata", params.tabId, async (tid, wc) => {
    const currentUrl = wc.getURL();
    const cookies = /^https?:\/\//i.test(currentUrl) ? await wc.session.cookies.get({ url: currentUrl }) : [];
    const safe = redactCookieList(cookies);
    return { ok: true, tabId: tid, origin: extractOrigin(currentUrl), count: safe.length, cookies: safe };
  });
}

export async function browserDownload(
  service: BrowserService,
  params: { url: string; tabId?: string },
): Promise<Record<string, unknown>> {
  const valid = validateNavigationUrl(params.url, service.getSettings().searchEngine);
  if (!valid.ok || valid.url === "about:blank") {
    throw new Error(valid.ok ? "Valid http/https download URL required" : valid.error);
  }
  return runAgentAction(service, "browser_download", `Requesting download ${valid.url}`, params.tabId, async (tid, wc) => {
    const dec = await service.requestConfirmation({
      kind: "download",
      title: "Confirm Agent Download",
      message: `Allow agent to trigger download from ${valid.origin}?`,
      origin: valid.origin,
      details: valid.url,
    });
    if (!dec.approved) throw new Error("User declined download");
    wc.downloadURL(valid.url);
    return { ok: true, tabId: tid, url: valid.url, started: true };
  });
}

export async function browserFindInPage(
  service: BrowserService,
  params: { query: string; forward?: boolean; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_find_in_page", `Finding "${params.query}"`, params.tabId, async (tid) => {
    service.findInPage(params.query, params.forward !== false, false, tid);
    await new Promise((r) => setTimeout(r, 80));
    const snap = service.getStateSnapshot();
    return { ok: true, tabId: tid, find: snap.find };
  });
}

export async function browserExecuteScript(
  service: BrowserService,
  params: { script: string; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_execute_script", "Executing page script", params.tabId, async (tid, wc) => {
    const trimmed = String(params.script ?? "").trim();
    if (!trimmed) throw new Error("'script' is required");
    const wrapped = `(async () => { ${trimmed} })()`;
    const result = await service.cdp.evaluate(tid, wc, wrapped, false);
    return { ok: true, tabId: tid, result };
  });
}

export async function browserWaitForNavigation(
  service: BrowserService,
  params: { timeoutMs?: number; selector?: string; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_wait_for_navigation", "Waiting for page load / selector", params.tabId, async (tid, wc) => {
    const timeoutMs = Math.min(30_000, Math.max(200, params.timeoutMs ?? 8_000));
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await service.waitIfPausedOrAborted();
      if (!wc.isLoading()) {
        if (!params.selector) {
          return { ok: true, tabId: tid, url: wc.getURL(), title: wc.getTitle() };
        }
        const matched = await service.cdp.evaluate<boolean>(
          tid,
          wc,
          `Boolean(document.querySelector(${JSON.stringify(params.selector)}))`,
        );
        if (matched) {
          return { ok: true, tabId: tid, selectorMatched: true, url: wc.getURL(), title: wc.getTitle() };
        }
      }
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error(params.selector ? `Timed out waiting for selector: ${params.selector}` : "Timed out waiting for navigation");
  });
}
