/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { agentHome } from "@ninide/storage";
import { extractOrigin } from "./security";
import { runAgentAction } from "./automation";
import type { BrowserService } from "./service";

async function resolveElementCenter(
  service: BrowserService,
  tabId: string,
  wc: Electron.WebContents,
  selector?: string,
  x?: number,
  y?: number,
): Promise<{ x: number; y: number; obscured?: boolean; sensitiveForm?: boolean; fileUpload?: boolean }> {
  if (typeof x === "number" && typeof y === "number") {
    return { x, y };
  }
  if (!selector) {
    throw new Error("Either 'selector' or numeric ('x', 'y') coordinates are required");
  }
  const rect = await service.cdp.evaluate<{
    found: boolean;
    hidden?: boolean;
    obscured?: boolean;
    x: number;
    y: number;
    sensitiveForm: boolean;
    fileUpload: boolean;
  }>(
    tabId,
    wc,
    `(() => {
      const sel = ${JSON.stringify(selector)};
      const deepFind = (root, css) => {
        try {
          const hit = root.querySelector(css);
          if (hit) return hit;
        } catch {}
        for (const el of root.querySelectorAll('*')) {
          if (el.shadowRoot) {
            const sub = deepFind(el.shadowRoot, css);
            if (sub) return sub;
          }
        }
        return null;
      };
      const findByText = (needle) => {
        const clean = needle.replace(/^["']|["']$/g, '').trim().toLowerCase();
        if (!clean) return null;
        const candidates = [];
        const walk = (root) => {
          for (const el of root.querySelectorAll('a,button,input,select,textarea,[role="button"],[role="link"],[role="tab"],[role="menuitem"],label,summary,h1,h2,h3,span,div')) {
            candidates.push(el);
            if (el.shadowRoot) walk(el.shadowRoot);
          }
        };
        walk(document);
        let partial = null;
        for (const el of candidates) {
          const txt = (el.innerText || el.textContent || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().toLowerCase();
          if (txt === clean) return el;
          if (!partial && txt.includes(clean)) partial = el;
        }
        return partial;
      };
      const el = sel.startsWith('text=') ? findByText(sel.slice(5)) : deepFind(document, sel);
      if (!el) return { found: false, x: 0, y: 0, sensitiveForm: false, fileUpload: false };
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width <= 0 || r.height <= 0 || cs.display === 'none' || cs.visibility === 'hidden') {
        return { found: true, hidden: true, x: 0, y: 0, sensitiveForm: false, fileUpload: false };
      }
      const cx = Math.round(r.left + r.width / 2);
      const cy = Math.round(r.top + r.height / 2);
      const hitEl = document.elementFromPoint(cx, cy);
      const obscured = Boolean(hitEl && !el.contains(hitEl) && !hitEl.contains(el));
      const text = ((el.innerText || el.value || '') + ' ' + (el.getAttribute('type') || '') + ' ' + (el.name || '')).toLowerCase();
      const form = el.closest('form');
      const sensitiveForm = Boolean(
        (el.getAttribute('type') === 'submit' && form && form.querySelector('input[type="password"],input[autocomplete*="cc-"]')) ||
        /checkout|pay now|place order|confirm purchase|delete account/i.test(text)
      );
      const fileUpload = el.tagName === 'INPUT' && el.getAttribute('type') === 'file';
      return { found: true, obscured, x: cx, y: cy, sensitiveForm, fileUpload };
    })()`,
  );
  if (!rect?.found) throw new Error(`Element not found for selector: ${selector}`);
  if (rect.hidden) throw new Error(`Element matching selector "${selector}" is currently hidden or zero-sized`);
  return rect;
}

export async function browserClick(
  service: BrowserService,
  params: { selector?: string; x?: number; y?: number; button?: "left" | "right" | "middle"; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_click", `Clicking ${params.selector ?? `(${params.x}, ${params.y})`}`, params.tabId, async (tid, wc) => {
    const pos = await resolveElementCenter(service, tid, wc, params.selector, params.x, params.y);
    const settings = service.getSettings();
    if (pos.fileUpload && settings.confirmUploads) {
      const decision = await service.requestConfirmation({
        kind: "upload",
        title: "Confirm File Upload Trigger",
        message: `Allow agent to trigger file upload selector ${params.selector}?`,
        origin: extractOrigin(wc.getURL()),
      });
      if (!decision.approved) throw new Error("User declined file upload action");
    }
    if (pos.sensitiveForm && settings.confirmSensitiveForms) {
      const decision = await service.requestConfirmation({
        kind: "sensitive_form",
        title: "Confirm Sensitive Form Submit",
        message: "This button submits a credential, checkout, or destructive form. Proceed?",
        origin: extractOrigin(wc.getURL()),
        details: params.selector,
      });
      if (!decision.approved) throw new Error("User declined sensitive form submission");
    }
    service.updateAgentStepCursor("browser_click", `Clicking at (${pos.x}, ${pos.y})`, tid, {
      x: pos.x,
      y: pos.y,
      clickPulse: Date.now(),
      cursorLabel: "Click",
    });
    await new Promise((r) => setTimeout(r, 90));
    await service.cdp.dispatchMouseClick(tid, wc, pos.x, pos.y, params.button ?? "left", 1);
    return { ok: true, tabId: tid, x: pos.x, y: pos.y, ...(pos.obscured ? { obscuredWarning: true } : {}), url: wc.getURL() };
  });
}

export async function browserType(
  service: BrowserService,
  params: { text: string; selector?: string; clear?: boolean; submit?: boolean; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_type", `Typing into ${params.selector ?? "focused element"}`, params.tabId, async (tid, wc) => {
    if (params.selector) {
      const pos = await resolveElementCenter(service, tid, wc, params.selector);
      service.updateAgentStepCursor("browser_type", `Typing at (${pos.x}, ${pos.y})`, tid, {
        x: pos.x,
        y: pos.y,
        clickPulse: Date.now(),
        cursorLabel: "Type",
      });
      await service.cdp.dispatchMouseClick(tid, wc, pos.x, pos.y, "left", 1);
      await service.cdp.evaluate(tid, wc, `(() => { const el = document.querySelector(${JSON.stringify(params.selector)}); if (el && typeof el.focus === 'function') el.focus(); })()`).catch(() => {});
      if (params.clear) {
        await service.cdp.pressKey(tid, wc, "Control+a");
        await service.cdp.pressKey(tid, wc, "Backspace");
      }
    }
    for (const ch of params.text) {
      await service.cdp.sendCdp(tid, wc, "Input.insertText", { text: ch });
    }
    if (params.submit) {
      await service.cdp.pressKey(tid, wc, "Enter");
    }
    return { ok: true, tabId: tid, length: params.text.length, submitted: Boolean(params.submit) };
  });
}

export async function browserFill(
  service: BrowserService,
  params: { selector: string; value: string; submit?: boolean; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_fill", `Filling ${params.selector}`, params.tabId, async (tid, wc) => {
    const pos = await resolveElementCenter(service, tid, wc, params.selector);
    const info = await service.cdp.evaluate<{ found: boolean; isSensitive: boolean }>(
      tid,
      wc,
      `(() => {
        const el = document.querySelector(${JSON.stringify(params.selector)});
        if (!el) return { found: false, isSensitive: false };
        const type = (el.getAttribute('type') || '').toLowerCase();
        const ac = (el.getAttribute('autocomplete') || '').toLowerCase();
        const isSensitive = type === 'password' || ac.includes('cc-') || ac.includes('password');
        return { found: true, isSensitive };
      })()`,
    );
    if (!info?.found) throw new Error(`Element not found: ${params.selector}`);
    if (info.isSensitive && service.getSettings().confirmSensitiveForms) {
      const dec = await service.requestConfirmation({
        kind: "sensitive_form",
        title: "Confirm Sensitive Input",
        message: `Allow agent to fill sensitive field "${params.selector}"?`,
        origin: extractOrigin(wc.getURL()),
      });
      if (!dec.approved) throw new Error("User declined filling sensitive field");
    }
    service.updateAgentStepCursor("browser_fill", `Filling ${params.selector}`, tid, {
      x: pos.x,
      y: pos.y,
      clickPulse: Date.now(),
      cursorLabel: "Fill",
    });
    await service.cdp.evaluate(
      tid,
      wc,
      `(() => {
        const el = document.querySelector(${JSON.stringify(params.selector)});
        if (!el) return;
        el.focus();
        if (el.isContentEditable) {
          el.textContent = ${JSON.stringify(params.value)};
        } else {
          const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
          if (setter) setter.call(el, ${JSON.stringify(params.value)});
          else el.value = ${JSON.stringify(params.value)};
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      })()`,
    );
    if (params.submit) await service.cdp.pressKey(tid, wc, "Enter");
    return { ok: true, tabId: tid, selector: params.selector, redactedLength: params.value.length };
  });
}

export async function browserSelect(
  service: BrowserService,
  params: { selector: string; value?: string; label?: string; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_select", `Selecting option in ${params.selector}`, params.tabId, async (tid, wc) => {
    const pos = await resolveElementCenter(service, tid, wc, params.selector).catch(() => null);
    if (pos) {
      service.updateAgentStepCursor("browser_select", `Selecting ${params.selector}`, tid, {
        x: pos.x,
        y: pos.y,
        clickPulse: Date.now(),
        cursorLabel: "Select",
      });
    }
    const result = await service.cdp.evaluate<{ ok: boolean; selectedValue?: string; selectedText?: string }>(
      tid,
      wc,
      `(() => {
        const sel = document.querySelector(${JSON.stringify(params.selector)});
        if (!(sel instanceof HTMLSelectElement)) return { ok: false };
        const opts = Array.from(sel.options);
        const match = opts.find(o => (${JSON.stringify(params.value ?? null)} !== null && o.value === ${JSON.stringify(params.value ?? null)}) || (${JSON.stringify(params.label ?? null)} !== null && o.text.trim() === ${JSON.stringify(params.label ?? null)}));
        if (!match) return { ok: false };
        sel.value = match.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        return { ok: true, selectedValue: match.value, selectedText: match.text };
      })()`,
    );
    if (!result?.ok) throw new Error(`Option not found in ${params.selector}`);
    const { ok: _ignored, ...rest } = result;
    return { ok: true, tabId: tid, ...rest };
  });
}

export async function browserPressKey(
  service: BrowserService,
  params: { key: string; selector?: string; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_press_key", `Pressing ${params.key}`, params.tabId, async (tid, wc) => {
    if (params.selector) {
      const pos = await resolveElementCenter(service, tid, wc, params.selector).catch(() => null);
      if (pos) {
        service.updateAgentStepCursor("browser_press_key", `Key ${params.key}`, tid, {
          x: pos.x,
          y: pos.y,
          cursorLabel: params.key,
        });
      }
      await service.cdp.evaluate(tid, wc, `document.querySelector(${JSON.stringify(params.selector)})?.focus()`);
    }
    await service.cdp.pressKey(tid, wc, params.key);
    return { ok: true, tabId: tid, key: params.key };
  });
}

export async function browserScroll(
  service: BrowserService,
  params: { deltaX?: number; deltaY?: number; selector?: string; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_scroll", "Scrolling page", params.tabId, async (tid, wc) => {
    const dx = Math.round(params.deltaX ?? 0);
    const dy = Math.round(params.deltaY ?? 480);
    const anchor = params.selector
      ? await resolveElementCenter(service, tid, wc, params.selector).catch(() => ({ x: 200, y: 200 }))
      : await service.cdp.evaluate<{ x: number; y: number }>(
          tid,
          wc,
          `({ x: Math.round((window.innerWidth || 400) / 2), y: Math.round((window.innerHeight || 400) / 2) })`,
        );
    service.updateAgentStepCursor("browser_scroll", `Scrolling (${dx}, ${dy})`, tid, {
      x: anchor.x,
      y: anchor.y,
      cursorLabel: "Scroll",
    });
    await service.cdp.dispatchMouseWheel(tid, wc, anchor.x, anchor.y, dx, dy);
    await new Promise((r) => setTimeout(r, 80));
    const pos = await service.cdp.evaluate<{ scrollX: number; scrollY: number }>(
      tid,
      wc,
      `({ scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY) })`,
    );
    return { ok: true, tabId: tid, ...(pos ?? { scrollX: 0, scrollY: 0 }) };
  });
}

export async function browserScreenshot(
  service: BrowserService,
  params: { fullPage?: boolean; savePath?: string; includeImage?: boolean; tabId?: string },
): Promise<Record<string, unknown>> {
  return runAgentAction(service, "browser_screenshot", "Capturing page screenshot", params.tabId, async (tid, wc) => {
    const res = await service.cdp.sendCdp<{ data?: string }>(tabIdOrTid(tid), wc, "Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: Boolean(params.fullPage),
    });
    const base64 = res.data ?? "";
    const outPath = params.savePath
      ? isAbsolute(params.savePath)
        ? resolve(params.savePath)
        : resolve(agentHome(), "browser", "screenshots", params.savePath)
      : resolve(agentHome(), "browser", "screenshots", `shot-${Date.now()}.png`);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, Buffer.from(base64, "base64"));
    const includeImage = params.includeImage !== false && base64.length > 0 && base64.length <= 2_000_000;
    return {
      ok: true,
      tabId: tid,
      savedPath: outPath,
      bytes: Math.round((base64.length * 3) / 4),
      mimeType: "image/png",
      ...(includeImage ? { base64Png: base64 } : {}),
    };
  });
}

function tabIdOrTid(tid: string): string {
  return tid;
}
