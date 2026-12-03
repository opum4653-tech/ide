/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain, webContents, type BrowserWindow, type WebContents } from "electron";

export interface BrowserAgentActionEvent {
  active: boolean;
  status?: string;
  action?: string;
  x?: number;
  y?: number;
  clickPulse?: number;
}

interface InteractiveElementInfo {
  index: number;
  tag: string;
  text: string;
  selector: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

const MAX_CAPTURED_LOGS = 40;
let registeredWebviewId: number | null = null;
let windowGetter: (() => BrowserWindow | null) | null = null;
let ipcRegistered = false;
let activeRunAbort: AbortController | null = null;
const attachedDebuggerIds = new Set<number>();
const consoleErrors: Array<{ level: string; text: string; at: string }> = [];
const networkErrors: Array<{ url: string; method: string; status?: number; reason?: string; at: string }> = [];
const webviewReadyWaiters: Array<(wc: WebContents | null) => void> = [];

function resolveWebviewWaiters(wc: WebContents | null): void {
  if (webviewReadyWaiters.length === 0) return;
  const list = webviewReadyWaiters.splice(0, webviewReadyWaiters.length);
  for (const w of list) w(wc);
}

export function emitBrowserAgentAction(payload: BrowserAgentActionEvent): void {
  const win = windowGetter?.();
  if (!win || win.isDestroyed()) return;
  try {
    win.webContents.send("browser://agent-action", payload);
  } catch {
    // window may be closing
  }
}

export function registerWebviewBridgeIpc(getWindow: () => BrowserWindow | null): void {
  windowGetter = getWindow;
  if (ipcRegistered) return;
  ipcRegistered = true;

  ipcMain.handle("browser:register-webview", (_e, payload: { webContentsId?: number }) => {
    const id = typeof payload?.webContentsId === "number" ? payload.webContentsId : null;
    if (id && id > 0) {
      registeredWebviewId = id;
      const wc = webContents.fromId(id);
      if (wc && !wc.isDestroyed()) {
        resolveWebviewWaiters(wc);
      }
    }
    return { ok: true, webContentsId: registeredWebviewId };
  });

  ipcMain.handle("browser:unregister-webview", (_e, payload: { webContentsId?: number }) => {
    const id = typeof payload?.webContentsId === "number" ? payload.webContentsId : null;
    if (!id || registeredWebviewId === id) {
      registeredWebviewId = null;
    }
    return { ok: true };
  });

  ipcMain.handle("browser:stop-agent", () => {
    if (activeRunAbort) {
      activeRunAbort.abort();
      activeRunAbort = null;
    }
    emitBrowserAgentAction({ active: false, status: "Stopped" });
    return { ok: true };
  });
}

function getActiveWebContentsIfOpen(): WebContents | null {
  if (!registeredWebviewId) return null;
  const wc = webContents.fromId(registeredWebviewId);
  if (!wc || wc.isDestroyed()) {
    registeredWebviewId = null;
    return null;
  }
  return wc;
}

async function ensureActiveWebContents(requestedUrl?: string): Promise<WebContents> {
  const existing = getActiveWebContentsIfOpen();
  if (existing) return existing;

  const win = windowGetter?.();
  if (win && !win.isDestroyed()) {
    try {
      win.webContents.send("browser://open-request", { url: requestedUrl ?? "" });
    } catch {
      // window may be closing
    }
    const waited = await new Promise<WebContents | null>((resolveWaiter) => {
      const timer = setTimeout(() => {
        const idx = webviewReadyWaiters.indexOf(onReady);
        if (idx >= 0) webviewReadyWaiters.splice(idx, 1);
        resolveWaiter(getActiveWebContentsIfOpen());
      }, 4_500);
      const onReady = (wc: WebContents | null) => {
        clearTimeout(timer);
        resolveWaiter(wc ?? getActiveWebContentsIfOpen());
      };
      webviewReadyWaiters.push(onReady);
    });
    if (waited && !waited.isDestroyed()) return waited;
  }
  throw new Error("In-app browser is not open and could not auto-open. Open Browser Preview in chat toolbar first.");
}

async function ensureDebugger(wc: WebContents): Promise<void> {
  const id = wc.id;
  if (!wc.debugger.isAttached()) {
    wc.debugger.attach("1.3");
  }
  if (!attachedDebuggerIds.has(id)) {
    attachedDebuggerIds.add(id);
    wc.once("destroyed", () => {
      attachedDebuggerIds.delete(id);
      if (registeredWebviewId === id) registeredWebviewId = null;
    });
    wc.debugger.on("message", (_event, method, params: Record<string, unknown>) => {
      if (method === "Runtime.exceptionThrown") {
        const details = params.exceptionDetails as { text?: string; exception?: { description?: string } } | undefined;
        const msg = details?.exception?.description || details?.text || "Uncaught exception";
        consoleErrors.push({ level: "error", text: msg.slice(0, 300), at: new Date().toISOString() });
        if (consoleErrors.length > MAX_CAPTURED_LOGS) consoleErrors.shift();
      } else if (method === "Log.entryAdded") {
        const entry = params.entry as { level?: string; text?: string } | undefined;
        if (entry?.level === "error" && entry.text) {
          consoleErrors.push({ level: "error", text: entry.text.slice(0, 300), at: new Date().toISOString() });
          if (consoleErrors.length > MAX_CAPTURED_LOGS) consoleErrors.shift();
        }
      } else if (method === "Network.responseReceived") {
        const resp = params.response as { url?: string; status?: number } | undefined;
        if (resp && typeof resp.status === "number" && resp.status >= 400) {
          networkErrors.push({
            url: String(resp.url ?? "").slice(0, 200),
            method: "HTTP",
            status: resp.status,
            at: new Date().toISOString(),
          });
          if (networkErrors.length > MAX_CAPTURED_LOGS) networkErrors.shift();
        }
      } else if (method === "Network.loadingFailed") {
        networkErrors.push({
          url: String(params.requestId ?? ""),
          method: "FAIL",
          reason: String(params.errorText ?? "loadingFailed"),
          at: new Date().toISOString(),
        });
        if (networkErrors.length > MAX_CAPTURED_LOGS) networkErrors.shift();
      }
    });
    await wc.debugger.sendCommand("Page.enable");
    await wc.debugger.sendCommand("Runtime.enable");
    await wc.debugger.sendCommand("Network.enable");
    await wc.debugger.sendCommand("Log.enable");
  }
}

export function beginInAppBrowserRun(): AbortSignal {
  activeRunAbort?.abort();
  activeRunAbort = new AbortController();
  return activeRunAbort.signal;
}

export function finishInAppBrowserRun(): void {
  activeRunAbort = null;
  emitBrowserAgentAction({ active: false });
}

function assertNotAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new Error("Stopped by user from browser toolbar");
  }
}

async function evalInWebview<T = unknown>(wc: WebContents, expression: string): Promise<T> {
  const res = (await wc.debugger.sendCommand("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  })) as { result?: { value?: T }; exceptionDetails?: { text?: string } };
  if (res.exceptionDetails) {
    throw new Error(res.exceptionDetails.text ?? "Webview evaluation failed");
  }
  return res.result?.value as T;
}

export async function runInAppBrowserAction(params: {
  action: "navigate" | "inspect" | "click" | "type" | "scroll" | "screenshot" | "eval" | "finish";
  url?: string;
  selector?: string;
  x?: number;
  y?: number;
  text?: string;
  submit?: boolean;
  deltaY?: number;
  script?: string;
  status?: string;
}): Promise<Record<string, unknown>> {
  if (params.action === "finish") {
    finishInAppBrowserRun();
    return { ok: true, finished: true };
  }

  const signal = activeRunAbort?.signal ?? beginInAppBrowserRun();
  assertNotAborted(signal);

  const wc = await ensureActiveWebContents(params.url);
  await ensureDebugger(wc);
  assertNotAborted(signal);

  switch (params.action) {
    case "navigate": {
      if (!params.url) throw new Error("'url' is required for navigate");
      emitBrowserAgentAction({ active: true, status: params.status ?? "Exploring", action: `Opening ${params.url}` });
      await wc.loadURL(params.url);
      return { ok: true, url: wc.getURL(), title: wc.getTitle() };
    }

    case "inspect": {
      emitBrowserAgentAction({ active: true, status: params.status ?? "Inspecting", action: "Scanning DOM & DevTools" });
      const elements = await evalInWebview<InteractiveElementInfo[]>(
        wc,
        `(() => {
          const nodes = Array.from(document.querySelectorAll('a,button,input,select,textarea,[role="button"],[role="tab"],[role="menuitem"]'));
          return nodes.slice(0, 45).map((el, index) => {
            const r = el.getBoundingClientRect();
            const idPart = el.id ? '#' + el.id : '';
            const clsPart = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '';
            return {
              index,
              tag: el.tagName.toLowerCase(),
              text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || '').trim().slice(0, 80),
              selector: el.tagName.toLowerCase() + idPart + clsPart,
              x: Math.round(r.left + r.width / 2),
              y: Math.round(r.top + r.height / 2),
              width: Math.round(r.width),
              height: Math.round(r.height),
            };
          }).filter((item) => item.width > 0 && item.height > 0);
        })()`,
      );
      return {
        ok: true,
        url: wc.getURL(),
        title: wc.getTitle(),
        interactiveElements: elements ?? [],
        consoleErrors: consoleErrors.slice(-15),
        networkErrors: networkErrors.slice(-15),
      };
    }

    case "click": {
      let cx = params.x;
      let cy = params.y;
      if ((cx === undefined || cy === undefined) && params.selector) {
        const rect = await evalInWebview<{ x: number; y: number } | null>(
          wc,
          `(() => {
            const el = document.querySelector(${JSON.stringify(params.selector)});
            if (!el) return null;
            el.scrollIntoView({ block: 'center', inline: 'center' });
            const r = el.getBoundingClientRect();
            return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
          })()`,
        );
        if (!rect) throw new Error(`Element not found: ${params.selector}`);
        cx = rect.x;
        cy = rect.y;
      }
      if (cx === undefined || cy === undefined) throw new Error("Provide 'selector' or ('x', 'y') for click");

      emitBrowserAgentAction({
        active: true,
        status: params.status ?? "Testing",
        action: params.selector ? `Clicking ${params.selector}` : `Clicking (${cx}, ${cy})`,
        x: cx,
        y: cy,
        clickPulse: Date.now(),
      });
      await wc.debugger.sendCommand("Input.dispatchMouseEvent", { type: "mouseMoved", x: cx, y: cy });
      await wc.debugger.sendCommand("Input.dispatchMouseEvent", { type: "mousePressed", x: cx, y: cy, button: "left", clickCount: 1 });
      await wc.debugger.sendCommand("Input.dispatchMouseEvent", { type: "mouseReleased", x: cx, y: cy, button: "left", clickCount: 1 });
      return { ok: true, clicked: { x: cx, y: cy, selector: params.selector } };
    }

    case "type": {
      if (params.text === undefined) throw new Error("'text' is required for type");
      if (params.selector) {
        await runInAppBrowserAction({ action: "click", selector: params.selector, status: "Typing" });
      }
      assertNotAborted(signal);
      emitBrowserAgentAction({ active: true, status: "Typing", action: `Typing "${params.text.slice(0, 24)}"` });
      await wc.debugger.sendCommand("Input.insertText", { text: params.text });
      if (params.submit) {
        await wc.debugger.sendCommand("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
        await wc.debugger.sendCommand("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      }
      return { ok: true, typed: params.text.length, submitted: Boolean(params.submit) };
    }

    case "scroll": {
      const dy = params.deltaY ?? 360;
      emitBrowserAgentAction({ active: true, status: "Exploring", action: dy >= 0 ? "Scrolling down" : "Scrolling up" });
      await wc.debugger.sendCommand("Input.dispatchMouseEvent", { type: "mouseWheel", x: 200, y: 200, deltaX: 0, deltaY: dy });
      return { ok: true, deltaY: dy };
    }

    case "screenshot": {
      emitBrowserAgentAction({ active: true, status: "Reviewing", action: "Capturing screenshot" });
      const shot = (await wc.debugger.sendCommand("Page.captureScreenshot", { format: "png" })) as { data?: string };
      return { ok: true, mimeType: "image/png", base64Length: shot.data?.length ?? 0, data: shot.data };
    }

    case "eval": {
      if (!params.script) throw new Error("'script' is required for eval");
      emitBrowserAgentAction({ active: true, status: "Inspecting", action: "Running DevTools eval" });
      const value = await evalInWebview(wc, params.script);
      return { ok: true, value };
    }
  }
}
