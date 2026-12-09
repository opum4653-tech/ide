/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { WebContents } from "electron";
import { product } from "@app/product";
import type { BrowserCdpBridge } from "./cdp";
import { getPageMetadataReport, getPerformanceReport } from "./cdpInspect";
import { redactUrl } from "./redaction";
import type { BrowserNetworkEntry, BrowserProjectReviewAudit } from "./types";
import { buildReviewAuditFromSamples, type RawDomAuditSample } from "./reviewAuditChecks";

export { buildReviewAuditFromSamples, type RawDomAuditSample } from "./reviewAuditChecks";

export async function runProjectReviewAudit(
  cdp: BrowserCdpBridge,
  tabId: string,
  wc: WebContents,
): Promise<BrowserProjectReviewAudit> {
  await cdp.attach(tabId, wc);
  const dom = await cdp.evaluate<RawDomAuditSample>(
    tabId,
    wc,
    `(() => {
      const vw = window.innerWidth || 0;
      const vh = window.innerHeight || 0;
      const sw = document.documentElement ? document.documentElement.scrollWidth : vw;
      const sh = document.documentElement ? document.documentElement.scrollHeight : vh;
      const makeSel = (el) => {
        if (el.id) return '#' + CSS.escape(el.id);
        const cls = typeof el.className === 'string' ? el.className.trim().split(/\\s+/).filter(Boolean).slice(0, 2).join('.') : '';
        return el.tagName.toLowerCase() + (cls ? '.' + cls : '');
      };
      const overflowOffenders = [];
      const smallTapTargets = [];
      for (const el of Array.from(document.querySelectorAll('body *')).slice(0, 600)) {
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        const st = getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        if (r.right > vw + 2 && overflowOffenders.length < 8) {
          overflowOffenders.push({ selector: makeSel(el), right: Math.round(r.right), width: Math.round(r.width) });
        }
        if (vw <= 500 && el.matches('a[href],button,input:not([type="hidden"]),select') && (r.width < 24 || r.height < 24) && smallTapTargets.length < 8) {
          smallTapTargets.push({ selector: makeSel(el), width: Math.round(r.width), height: Math.round(r.height) });
        }
      }
      const imgs = Array.from(document.querySelectorAll('img'));
      const brokenImages = imgs
        .filter(i => i.complete && i.naturalWidth === 0 && i.getAttribute('src'))
        .slice(0, 10)
        .map(i => ({ src: String(i.getAttribute('src') || '').slice(0, 180), alt: i.getAttribute('alt') || undefined }));
      const missingAltImages = imgs.filter(i => !i.hasAttribute('alt')).length;
      let unlabeledInputs = 0;
      for (const inp of Array.from(document.querySelectorAll('input:not([type="hidden"]),select,textarea'))) {
        const hasLabel = Boolean(
          inp.getAttribute('aria-label') ||
          inp.getAttribute('aria-labelledby') ||
          inp.getAttribute('placeholder') ||
          inp.getAttribute('title') ||
          inp.closest('label') ||
          (inp.id && document.querySelector('label[for="' + CSS.escape(inp.id) + '"]'))
        );
        if (!hasLabel) unlabeledInputs += 1;
      }
      let unnamedButtons = 0;
      for (const btn of Array.from(document.querySelectorAll('button,[role="button"]'))) {
        const label = (btn.innerText || btn.getAttribute('aria-label') || btn.getAttribute('title') || '').trim();
        if (!label) unnamedButtons += 1;
      }
      const seenIds = new Set();
      let duplicateIdCount = 0;
      for (const el of Array.from(document.querySelectorAll('[id]'))) {
        if (seenIds.has(el.id)) duplicateIdCount += 1;
        else seenIds.add(el.id);
      }
      const ranks = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6')).map(h => Number(h.tagName.slice(1)));
      let skippedHeadings = false;
      for (let i = 1; i < ranks.length; i++) {
        if (ranks[i] - ranks[i - 1] > 1) { skippedHeadings = true; break; }
      }
      return {
        innerWidth: vw,
        innerHeight: vh,
        scrollWidth: sw,
        scrollHeight: sh,
        overflowOffenders,
        smallTapTargets,
        brokenImages,
        lang: document.documentElement ? document.documentElement.getAttribute('lang') : null,
        missingAltImages,
        unlabeledInputs,
        unnamedButtons,
        duplicateIdCount,
        skippedHeadings,
      };
    })()`,
  );

  const [performance, seo] = await Promise.all([
    getPerformanceReport(cdp, tabId, wc).catch(() => ({})),
    getPageMetadataReport(cdp, tabId, wc).catch(() => ({})),
  ]);

  return buildReviewAuditFromSamples({
    tabId,
    url: redactUrl(wc.getURL()),
    title: wc.getTitle(),
    consoleEntries: cdp.getConsole(tabId),
    pageErrors: cdp.getPageErrors(tabId),
    networkEntries: cdp.getNetwork(tabId),
    dom,
    performance,
    seo,
  });
}

export function buildHarExport(tabUrl: string, entries: readonly BrowserNetworkEntry[]): Record<string, unknown> {
  return {
    log: {
      version: "1.2",
      creator: { name: `${product.nameShort} Chromium Browser`, version: "1.0" },
      pages: [
        {
          startedDateTime: entries[0]?.timestamp ?? new Date().toISOString(),
          id: "page_1",
          title: redactUrl(tabUrl),
        },
      ],
      entries: entries.map((e) => ({
        pageref: "page_1",
        startedDateTime: e.timestamp,
        time: e.durationMs ?? 0,
        request: {
          method: e.method,
          url: e.url,
          httpVersion: "HTTP/1.1",
          headers: Object.entries(e.requestHeaders ?? {}).map(([name, value]) => ({ name, value })),
          queryString: [],
          headersSize: -1,
          bodySize: -1,
        },
        response: {
          status: e.status ?? 0,
          statusText: e.statusText ?? (e.failedReason || ""),
          httpVersion: "HTTP/1.1",
          headers: Object.entries(e.responseHeaders ?? {}).map(([name, value]) => ({ name, value })),
          content: {
            size: e.encodedDataLength ?? 0,
            mimeType: e.mimeType ?? "application/octet-stream",
          },
          headersSize: -1,
          bodySize: e.encodedDataLength ?? -1,
        },
        cache: {},
        timings: { wait: e.durationMs ?? 0, receive: 0 },
      })),
    },
  };
}
