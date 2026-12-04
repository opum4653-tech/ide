/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { capturePageSnapshot, getPageDom, getPageMetadataReport } from "./cdpInspect";
import { runAgentAction } from "./automation";
import type { BrowserService } from "./service";

export async function browserGetSnapshot(
  service: BrowserService,
  params: { tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_snapshot", "Capturing interactive snapshot", params.tabId, async (tid, wc) => {
    const snap = await capturePageSnapshot(service.cdp, tid, wc);
    return {
      ok: true,
      ...(snap.blockerDetected ? { blockerDetected: snap.blockerDetected, requiresUserAction: true } : {}),
      ...snap,
    };
  });
}

export async function browserGetDom(
  service: BrowserService,
  params: { tabId?: string; selector?: string; maxLength?: number },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_dom", "Reading DOM structure", params.tabId, async (tid, wc) => {
    const dom = await getPageDom(service.cdp, tid, wc, params.selector, Math.min(48_000, Math.max(500, params.maxLength ?? 24_000)));
    return { ok: Boolean(dom.found), tabId: tid, url: wc.getURL(), ...dom };
  });
}

export async function browserGetAccessibilityTree(
  service: BrowserService,
  params: { tabId?: string; maxNodes?: number },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_accessibility_tree", "Inspecting accessibility tree", params.tabId, async (tid, wc) => {
    const maxNodes = Math.min(250, Math.max(10, params.maxNodes ?? 120));
    const ax = await service.cdp.sendCdp<{ nodes?: Array<Record<string, unknown>> }>(tid, wc, "Accessibility.getFullAXTree");
    const rawNodes = Array.isArray(ax.nodes) ? ax.nodes : [];
    const concise = rawNodes
      .filter((n) => !n.ignored)
      .slice(0, maxNodes)
      .map((n) => ({
        nodeId: n.nodeId,
        role: (n.role as { value?: unknown })?.value ?? null,
        name: (n.name as { value?: unknown })?.value ?? null,
        value: (n.value as { value?: unknown })?.value ?? null,
        childIds: Array.isArray(n.childIds) ? n.childIds.slice(0, 12) : [],
      }));
    return { ok: true, tabId: tid, totalNodes: rawNodes.length, returnedNodes: concise.length, nodes: concise };
  });
}

export async function browserGetElementInfo(
  service: BrowserService,
  params: { selector?: string; x?: number; y?: number; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_element_info", "Inspecting element info", params.tabId, async (tid, wc) => {
    const res = await service.cdp.evaluate<Record<string, unknown>>(
      tid,
      wc,
      `(() => {
        const sel = ${JSON.stringify(params.selector ?? null)};
        const px = ${typeof params.x === "number" ? params.x : "null"};
        const py = ${typeof params.y === "number" ? params.y : "null"};
        const el = sel ? document.querySelector(sel) : (px !== null && py !== null ? document.elementFromPoint(px, py) : null);
        if (!el) return { found: false, error: 'Element not found' };
        const rect = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        const attrs = {};
        for (const a of Array.from(el.attributes)) {
          attrs[a.name] = a.name.toLowerCase() === 'value' && el.getAttribute('type') === 'password' ? '***' : a.value.slice(0, 160);
        }
        return {
          found: true,
          tagName: el.tagName.toLowerCase(),
          text: (el.innerText || el.textContent || '').trim().slice(0, 500),
          attributes: attrs,
          bounds: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
          computedStyle: {
            display: cs.display,
            visibility: cs.visibility,
            color: cs.color,
            backgroundColor: cs.backgroundColor,
            fontSize: cs.fontSize,
            fontFamily: cs.fontFamily,
            position: cs.position,
            zIndex: cs.zIndex,
          },
        };
      })()`,
    );
    return { ok: Boolean(res?.found), tabId: tid, ...res };
  });
}

export async function browserGetLinks(
  service: BrowserService,
  params: { tabId?: string; limit?: number },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_links", "Extracting page links", params.tabId, async (tid, wc) => {
    const limit = Math.min(200, Math.max(1, params.limit ?? 80));
    const links = await service.cdp.evaluate<Array<Record<string, unknown>>>(
      tid,
      wc,
      `Array.from(document.querySelectorAll('a[href]')).slice(0, ${limit}).map(a => ({
        href: a.href,
        rawHref: a.getAttribute('href'),
        text: (a.innerText || a.getAttribute('aria-label') || '').trim().slice(0, 120),
        target: a.getAttribute('target') || undefined,
      }))`,
    );
    return { ok: true, tabId: tid, count: links?.length ?? 0, links: links ?? [] };
  });
}

export async function browserGetForms(service: BrowserService, params: { tabId?: string }): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_forms", "Inspecting page forms", params.tabId, async (tid, wc) => {
    const forms = await service.cdp.evaluate<Array<Record<string, unknown>>>(
      tid,
      wc,
      `Array.from(document.forms).slice(0, 25).map((form, idx) => ({
        index: idx,
        id: form.id || undefined,
        name: form.getAttribute('name') || undefined,
        action: form.action || undefined,
        method: (form.method || 'GET').toUpperCase(),
        fields: Array.from(form.querySelectorAll('input,select,textarea,button')).slice(0, 40).map(el => ({
          tag: el.tagName.toLowerCase(),
          type: el.getAttribute('type') || undefined,
          name: el.getAttribute('name') || undefined,
          id: el.id || undefined,
          placeholder: el.getAttribute('placeholder') || undefined,
          required: Boolean(el.required),
        })),
      }))`,
    );
    return { ok: true, tabId: tid, count: forms?.length ?? 0, forms: forms ?? [] };
  });
}

export async function browserGetPageMetadata(
  service: BrowserService,
  params: { tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_get_page_metadata", "Reading SEO & page metadata", params.tabId, async (tid, wc) => {
    const report = await getPageMetadataReport(service.cdp, tid, wc);
    return { ok: true, tabId: tid, ...report };
  });
}
