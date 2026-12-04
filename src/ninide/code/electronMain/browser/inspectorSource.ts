/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { WebContents } from "electron";
import type { BrowserCdpBridge } from "./cdp";
import { redactText, redactUrl } from "./redaction";

export async function getPageSourceCdp(
  cdp: BrowserCdpBridge,
  tabId: string,
  wc: WebContents,
  maxLength = 40_000,
): Promise<{ ok: boolean; tabId: string; url: string; length: number; truncated: boolean; source: string }> {
  await cdp.attach(tabId, wc);
  await cdp.sendCdp(tabId, wc, "DOM.enable").catch(() => {});
  const doc = await cdp.sendCdp<{ root?: { nodeId?: number } }>(tabId, wc, "DOM.getDocument", { depth: 1 });
  let rawHtml = "";
  if (doc.root?.nodeId) {
    const out = await cdp.sendCdp<{ outerHTML?: string }>(tabId, wc, "DOM.getOuterHTML", { nodeId: doc.root.nodeId }).catch(() => ({ outerHTML: "" }));
    rawHtml = out.outerHTML ?? "";
  }
  if (!rawHtml) {
    rawHtml = await cdp.evaluate<string>(tabId, wc, "document.documentElement ? document.documentElement.outerHTML : ''");
  }
  const safeLimit = Math.min(80_000, Math.max(1_000, maxLength));
  const safe = redactText(rawHtml, safeLimit);
  return {
    ok: true,
    tabId,
    url: redactUrl(wc.getURL()),
    length: rawHtml.length,
    truncated: rawHtml.length > safeLimit,
    source: safe,
  };
}

export async function listPageResourcesCdp(
  cdp: BrowserCdpBridge,
  tabId: string,
  wc: WebContents,
): Promise<{ ok: boolean; tabId: string; frameId: string; count: number; resources: Array<{ url: string; type: string; mimeType: string }> }> {
  await cdp.attach(tabId, wc);
  await cdp.sendCdp(tabId, wc, "Page.enable").catch(() => {});
  const tree = await cdp.sendCdp<{
    frameTree?: {
      frame?: { id?: string; url?: string };
      resources?: Array<{ url?: string; type?: string; mimeType?: string }>;
      childFrames?: Array<{ frame?: { id?: string }; resources?: Array<{ url?: string; type?: string; mimeType?: string }> }>;
    };
  }>(tabId, wc, "Page.getResourceTree");

  const frameId = tree.frameTree?.frame?.id ?? "";
  const all = [
    ...(tree.frameTree?.resources ?? []),
    ...(tree.frameTree?.childFrames ?? []).flatMap((f) => f.resources ?? []),
  ];
  const resources = all
    .filter((r) => Boolean(r.url))
    .slice(0, 120)
    .map((r) => ({
      url: redactUrl(String(r.url)),
      type: String(r.type ?? "Other"),
      mimeType: String(r.mimeType ?? ""),
    }));
  return { ok: true, tabId, frameId, count: resources.length, resources };
}

export async function getResourceContentCdp(
  cdp: BrowserCdpBridge,
  tabId: string,
  wc: WebContents,
  resourceUrl: string,
  maxLength = 32_000,
): Promise<{ ok: boolean; tabId: string; url: string; base64Encoded: boolean; truncated: boolean; content: string }> {
  await cdp.attach(tabId, wc);
  await cdp.sendCdp(tabId, wc, "Page.enable").catch(() => {});
  const tree = await cdp.sendCdp<{
    frameTree?: { frame?: { id?: string } };
  }>(tabId, wc, "Page.getResourceTree");
  const frameId = tree.frameTree?.frame?.id;
  if (!frameId) {
    throw new Error("Active page frame ID unavailable");
  }
  const cleanTarget = String(resourceUrl ?? "").trim();
  if (!cleanTarget) {
    throw new Error("'url' is required");
  }
  const res = await cdp.sendCdp<{ content?: string; base64Encoded?: boolean }>(tabId, wc, "Page.getResourceContent", {
    frameId,
    url: cleanTarget,
  });
  const raw = res.content ?? "";
  const limit = Math.min(64_000, Math.max(500, maxLength));
  const content = res.base64Encoded ? raw.slice(0, limit) : redactText(raw, limit);
  return {
    ok: true,
    tabId,
    url: redactUrl(cleanTarget),
    base64Encoded: Boolean(res.base64Encoded),
    truncated: raw.length > limit,
    content,
  };
}
