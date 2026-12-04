/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { WebContents } from "electron";
import type { BrowserCdpBridge } from "./cdp";
import { redactStorageEntries } from "./redaction";
import { detectHumanGate } from "./security";
import type { BrowserPageSnapshot } from "./types";

export async function capturePageSnapshot(bridge: BrowserCdpBridge, tabId: string, wc: WebContents): Promise<BrowserPageSnapshot> {
  const data = await bridge.evaluate<{
    title: string;
    viewport: { width: number; height: number; scrollX: number; scrollY: number; scrollHeight: number };
    elements: BrowserPageSnapshot["interactiveElements"];
    textExcerpt: string;
    hasCaptchaFrame: boolean;
    hasPaymentForm: boolean;
    hasOtpForm: boolean;
  }>(
    tabId,
    wc,
    `(() => {
      const vw = window.innerWidth || 0;
      const vh = window.innerHeight || 0;
      const nodes = [];
      const seen = new Set();
      const collect = (root) => {
        if (!root || nodes.length >= 160) return;
        const matched = root.querySelectorAll('a,button,input,select,textarea,[contenteditable="true"],[role="button"],[role="link"],[role="tab"],[role="menuitem"],[tabindex]');
        for (const el of matched) {
          if (!seen.has(el)) { seen.add(el); nodes.push(el); }
          if (nodes.length >= 160) break;
        }
        const all = root.querySelectorAll('*');
        for (const el of all) {
          if (el.shadowRoot) collect(el.shadowRoot);
          if (nodes.length >= 160) break;
        }
      };
      collect(document);
      const buildSelector = (el) => {
        if (el.id) return '#' + CSS.escape(el.id);
        const testId = el.getAttribute('data-testid');
        if (testId) return '[data-testid="' + testId.replace(/"/g, '\\\\"') + '"]';
        const name = el.getAttribute('name');
        if (name) return el.tagName.toLowerCase() + '[name="' + name.replace(/"/g, '\\\\"') + '"]';
        const parts = [];
        let cur = el;
        while (cur && cur.nodeType === 1 && parts.length < 4) {
          let seg = cur.tagName.toLowerCase();
          if (cur.parentElement) {
            const sibs = Array.from(cur.parentElement.children).filter(s => s.tagName === cur.tagName);
            if (sibs.length > 1) seg += ':nth-of-type(' + (sibs.indexOf(cur) + 1) + ')';
          }
          parts.unshift(seg);
          cur = cur.parentElement;
        }
        return parts.join(' > ');
      };
      const interactive = [];
      for (let i = 0; i < nodes.length && interactive.length < 85; i++) {
        const el = nodes[i];
        const r = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        const cx = Math.round(r.left + r.width / 2);
        const cy = Math.round(r.top + r.height / 2);
        const visible = r.width > 1 && r.height > 1 && style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
        const inViewport = visible && r.bottom >= 0 && r.top <= vh && r.right >= 0 && r.left <= vw;
        const hitEl = inViewport ? document.elementFromPoint(cx, cy) : null;
        const obscured = Boolean(inViewport && hitEl && !el.contains(hitEl) && !hitEl.contains(el));
        const tag = el.tagName.toLowerCase();
        const type = tag === 'input' ? (el.getAttribute('type') || 'text') : undefined;
        const rawVal = 'value' in el && typeof el.value === 'string' ? el.value : (el.isContentEditable ? (el.textContent || '') : '');
        const valuePreview = type === 'password' ? (rawVal ? '***' : '') : rawVal.slice(0, 60);
        interactive.push({
          index: interactive.length,
          tag,
          role: el.getAttribute('role') || tag,
          text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || '').trim().slice(0, 80),
          selector: buildSelector(el),
          ariaLabel: el.getAttribute('aria-label') || undefined,
          href: tag === 'a' ? (el.getAttribute('href') || undefined) : undefined,
          type,
          valuePreview: valuePreview || undefined,
          disabled: Boolean(el.disabled),
          visible,
          inViewport,
          obscured,
          x: cx,
          y: cy,
          width: Math.round(r.width),
          height: Math.round(r.height),
        });
      }
      const hasCaptchaFrame = Boolean(document.querySelector('iframe[src*="recaptcha"],iframe[src*="hcaptcha"],iframe[src*="challenges.cloudflare.com"],.g-recaptcha,.h-captcha,.cf-turnstile'));
      const hasPaymentForm = Boolean(document.querySelector('input[autocomplete*="cc-"],input[name*="card"],input[name*="cvv"]'));
      const hasOtpForm = Boolean(document.querySelector('input[autocomplete="one-time-code"],input[name*="otp" i]'));
      return {
        title: document.title || '',
        viewport: {
          width: window.innerWidth,
          height: window.innerHeight,
          scrollX: Math.round(window.scrollX),
          scrollY: Math.round(window.scrollY),
          scrollHeight: document.documentElement ? document.documentElement.scrollHeight : 0,
        },
        elements: interactive,
        textExcerpt: (document.body ? document.body.innerText : '').trim().slice(0, 4000),
        hasCaptchaFrame,
        hasPaymentForm,
        hasOtpForm,
      };
    })()`,
  );

  const blockerDetected = detectHumanGate({
    url: wc.getURL(),
    title: data?.title ?? wc.getTitle(),
    textExcerpt: data?.textExcerpt ?? "",
    hasCaptchaFrame: data?.hasCaptchaFrame,
    hasPaymentForm: data?.hasPaymentForm,
    hasOtpForm: data?.hasOtpForm,
  });

  return {
    tabId,
    url: wc.getURL(),
    title: data?.title || wc.getTitle(),
    viewport: data?.viewport ?? { width: 0, height: 0, scrollX: 0, scrollY: 0, scrollHeight: 0 },
    interactiveElements: data?.elements ?? [],
    textExcerpt: data?.textExcerpt ?? "",
    ...(blockerDetected ? { blockerDetected } : {}),
  };
}

export async function getPageDom(bridge: BrowserCdpBridge, tabId: string, wc: WebContents, selector?: string, outerHtmlMax = 24_000): Promise<Record<string, unknown>> {
  return bridge.evaluate<Record<string, unknown>>(
    tabId,
    wc,
    `(() => {
      const sel = ${JSON.stringify(selector ?? null)};
      const root = sel ? document.querySelector(sel) : (document.body || document.documentElement);
      if (!root) return { found: false, error: 'Selector not found' };
      const html = root.outerHTML || '';
      const text = (root.innerText || root.textContent || '').trim();
      return {
        found: true,
        tagName: root.tagName ? root.tagName.toLowerCase() : 'document',
        truncated: html.length > ${outerHtmlMax},
        htmlLength: html.length,
        html: html.slice(0, ${outerHtmlMax}),
        text: text.slice(0, 8000),
      };
    })()`,
  );
}

export async function getPageMetadataReport(bridge: BrowserCdpBridge, tabId: string, wc: WebContents): Promise<Record<string, unknown>> {
  return bridge.evaluate<Record<string, unknown>>(
    tabId,
    wc,
    `(() => {
      const meta = {};
      const openGraph = {};
      const twitter = {};
      for (const el of Array.from(document.querySelectorAll('meta[name],meta[property]'))) {
        const key = el.getAttribute('name') || el.getAttribute('property');
        if (!key) continue;
        const val = el.getAttribute('content') || '';
        meta[key] = val;
        if (key.startsWith('og:')) openGraph[key] = val;
        else if (key.startsWith('twitter:')) twitter[key] = val;
      }
      const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || null;
      const headings = Array.from(document.querySelectorAll('h1,h2,h3,h4,h5,h6')).slice(0, 40).map(h => ({
        tag: h.tagName.toLowerCase(),
        text: (h.innerText || '').trim().slice(0, 140),
      }));
      const jsonLdScripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
      const jsonLdTypes = [];
      for (const s of jsonLdScripts.slice(0, 10)) {
        try {
          const parsed = JSON.parse(s.textContent || '{}');
          if (parsed && parsed['@type']) jsonLdTypes.push(String(parsed['@type']));
        } catch {
          // ignore invalid JSON-LD blocks
        }
      }
      let internalLinksCount = 0;
      let externalLinksCount = 0;
      const currentOrigin = location.origin;
      for (const a of Array.from(document.querySelectorAll('a[href]'))) {
        try {
          const u = new URL(a.getAttribute('href') || '', location.href);
          if (u.protocol === 'http:' || u.protocol === 'https:') {
            if (u.origin === currentOrigin) internalLinksCount += 1;
            else externalLinksCount += 1;
          }
        } catch {
          // ignore malformed href
        }
      }
      const imagesMissingAlt = Array.from(document.querySelectorAll('img')).filter(i => !i.hasAttribute('alt')).length;
      const viewportContent = meta.viewport || null;
      return {
        url: location.href,
        title: document.title || '',
        lang: document.documentElement?.getAttribute('lang') || null,
        canonical,
        description: meta.description || meta['og:description'] || null,
        robots: meta.robots || null,
        viewport: viewportContent,
        hasMobileViewport: Boolean(viewportContent && /width\s*=\s*device-width/i.test(viewportContent)),
        h1Count: document.querySelectorAll('h1').length,
        headings,
        imagesMissingAlt,
        openGraph,
        twitter,
        jsonLdCount: jsonLdScripts.length,
        jsonLdTypes,
        internalLinksCount,
        externalLinksCount,
        meta,
      };
    })()`,
  );
}

export async function getPerformanceReport(bridge: BrowserCdpBridge, tabId: string, wc: WebContents): Promise<Record<string, unknown>> {
  const cdpMetrics = await bridge.sendCdp<{ metrics?: Array<{ name: string; value: number }> }>(tabId, wc, "Performance.getMetrics").catch(() => ({ metrics: [] }));
  const nav = await bridge.evaluate<Record<string, unknown>>(
    tabId,
    wc,
    `(() => {
      const navEntry = performance.getEntriesByType('navigation')[0];
      const paints = performance.getEntriesByType('paint').map(p => ({ name: p.name, startTime: Math.round(p.startTime) }));
      const lcpEntries = performance.getEntriesByType('largest-contentful-paint');
      const lastLcp = lcpEntries && lcpEntries.length ? Math.round(lcpEntries[lcpEntries.length - 1].startTime) : null;
      const layoutShifts = performance.getEntriesByType('layout-shift');
      const clsValue = layoutShifts && layoutShifts.length
        ? Number(layoutShifts.filter(e => !e.hadRecentInput).reduce((acc, e) => acc + (e.value || 0), 0).toFixed(4))
        : null;
      const longTasks = performance.getEntriesByType('longtask');
      const resources = performance.getEntriesByType('resource');
      const slowestResources = [...resources]
        .sort((a, b) => (b.duration || 0) - (a.duration || 0))
        .slice(0, 10)
        .map(r => ({
          name: String(r.name || '').slice(0, 160),
          initiatorType: r.initiatorType || 'other',
          durationMs: Math.round(r.duration || 0),
          transferSize: typeof r.transferSize === 'number' ? r.transferSize : null,
        }));
      return {
        domContentLoadedMs: navEntry ? Math.round(navEntry.domContentLoadedEventEnd) : null,
        loadEventMs: navEntry ? Math.round(navEntry.loadEventEnd) : null,
        ttfbMs: navEntry ? Math.round(navEntry.responseStart - navEntry.requestStart) : null,
        transferSizeBytes: navEntry ? navEntry.transferSize : null,
        paints,
        lcpMs: lastLcp,
        cls: clsValue,
        longTaskCount: longTasks ? longTasks.length : null,
        longTaskTotalMs: longTasks && longTasks.length ? Math.round(longTasks.reduce((acc, t) => acc + (t.duration || 0), 0)) : null,
        resourceCount: resources.length,
        slowestResources,
      };
    })()`,
  );
  return { ...nav, cdpMetrics: (cdpMetrics.metrics ?? []).slice(0, 30) };
}

export async function getStorageReport(
  bridge: BrowserCdpBridge,
  tabId: string,
  wc: WebContents,
  kind: "local" | "session" | "both" = "both",
): Promise<Record<string, unknown>> {
  const raw = await bridge.evaluate<{ local: Array<{ key: string; value: string }>; session: Array<{ key: string; value: string }> }>(
    tabId,
    wc,
    `(() => {
      const readStore = (s) => {
        const out = [];
        for (let i = 0; i < s.length && i < 100; i++) {
          const k = s.key(i);
          if (k !== null) out.push({ key: k, value: String(s.getItem(k) ?? '') });
        }
        return out;
      };
      return {
        local: ${kind === "session" ? "[]" : "readStore(window.localStorage)"},
        session: ${kind === "local" ? "[]" : "readStore(window.sessionStorage)"},
      };
    })()`,
  );
  return {
    origin: (() => {
      try {
        return new URL(wc.getURL()).origin;
      } catch {
        return wc.getURL();
      }
    })(),
    localStorage: redactStorageEntries(raw?.local ?? []),
    sessionStorage: redactStorageEntries(raw?.session ?? []),
  };
}
