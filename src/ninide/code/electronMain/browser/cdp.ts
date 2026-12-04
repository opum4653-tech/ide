/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { WebContents } from "electron";
import { randomUUID } from "node:crypto";
import { dispatchCdpKeyCombo, dispatchCdpMouseClick, dispatchCdpMouseWheel } from "./cdpInput";
import { redactHeaders, redactText, redactUrl } from "./redaction";
import type { BrowserConsoleEntry, BrowserNetworkEntry, BrowserPageError } from "./types";

const MAX_CONSOLE = 400;
const MAX_ERRORS = 200;
const MAX_NETWORK = 400;

interface TabTelemetry {
  console: BrowserConsoleEntry[];
  errors: BrowserPageError[];
  network: BrowserNetworkEntry[];
  pendingByRequestId: Map<string, BrowserNetworkEntry>;
  attached: boolean;
  detachDebugger?: () => void;
}

export class BrowserCdpBridge {
  private readonly telemetryByTab = new Map<string, TabTelemetry>();
  private readonly syntheticInputDepthByTab = new Map<string, number>();
  private onInspectNodeRequestedCb?: (tabId: string, backendNodeId: number) => void;

  setOnInspectNodeRequested(cb: (tabId: string, backendNodeId: number) => void): void {
    this.onInspectNodeRequestedCb = cb;
  }

  isSyntheticInputActive(tabId: string): boolean {
    return (this.syntheticInputDepthByTab.get(tabId) ?? 0) > 0;
  }

  private async runSyntheticInput<T>(tabId: string, work: () => Promise<T>): Promise<T> {
    const prev = this.syntheticInputDepthByTab.get(tabId) ?? 0;
    this.syntheticInputDepthByTab.set(tabId, prev + 1);
    try {
      return await work();
    } finally {
      const next = (this.syntheticInputDepthByTab.get(tabId) ?? 1) - 1;
      if (next <= 0) this.syntheticInputDepthByTab.delete(tabId);
      else this.syntheticInputDepthByTab.set(tabId, next);
    }
  }

  private ensureStore(tabId: string): TabTelemetry {
    let store = this.telemetryByTab.get(tabId);
    if (!store) {
      store = {
        console: [],
        errors: [],
        network: [],
        pendingByRequestId: new Map(),
        attached: false,
      };
      this.telemetryByTab.set(tabId, store);
    }
    return store;
  }

  async attach(tabId: string, wc: WebContents): Promise<void> {
    if (wc.isDestroyed()) throw new Error("Tab WebContents has been destroyed");
    const store = this.ensureStore(tabId);
    if (!wc.debugger.isAttached()) {
      wc.debugger.attach("1.3");
    }
    if (store.attached) return;
    store.attached = true;

    const pushConsole = (entry: BrowserConsoleEntry) => {
      store.console.push(entry);
      if (store.console.length > MAX_CONSOLE) store.console.shift();
    };
    const pushError = (entry: BrowserPageError) => {
      store.errors.push(entry);
      if (store.errors.length > MAX_ERRORS) store.errors.shift();
    };
    const pushNetwork = (entry: BrowserNetworkEntry) => {
      store.network.push(entry);
      if (store.network.length > MAX_NETWORK) store.network.shift();
    };

    const onMessage = (_ev: Electron.Event, method: string, params: Record<string, unknown>) => {
      if (method === "Runtime.consoleAPICalled") {
        const levelRaw = String(params.type ?? "log");
        const level =
          levelRaw === "warning" ? "warn" : levelRaw === "error" || levelRaw === "info" || levelRaw === "debug" ? levelRaw : "log";
        const args = Array.isArray(params.args) ? params.args : [];
        const msg = args
          .map((a) => {
            const obj = a as { value?: unknown; description?: string };
            return obj?.value !== undefined ? String(obj.value) : String(obj?.description ?? "");
          })
          .filter(Boolean)
          .join(" ");
        pushConsole({
          id: randomUUID(),
          tabId,
          level,
          text: redactText(msg, 800),
          timestamp: new Date().toISOString(),
        });
      } else if (method === "Runtime.exceptionThrown") {
        const details = params.exceptionDetails as
          | { text?: string; url?: string; lineNumber?: number; columnNumber?: number; exception?: { description?: string } }
          | undefined;
        const msg = redactText(details?.exception?.description || details?.text || "Uncaught exception", 800);
        pushConsole({ id: randomUUID(), tabId, level: "error", text: msg, source: details?.url, line: details?.lineNumber, timestamp: new Date().toISOString() });
        pushError({
          id: randomUUID(),
          tabId,
          message: msg,
          url: details?.url ? redactUrl(details.url) : undefined,
          line: details?.lineNumber,
          column: details?.columnNumber,
          timestamp: new Date().toISOString(),
        });
      } else if (method === "Log.entryAdded") {
        const entry = params.entry as { level?: string; text?: string; url?: string; lineNumber?: number } | undefined;
        if (!entry?.text) return;
        const lvl = entry.level === "warning" ? "warn" : entry.level === "error" ? "error" : "info";
        pushConsole({
          id: randomUUID(),
          tabId,
          level: lvl,
          text: redactText(entry.text, 800),
          source: entry.url ? redactUrl(entry.url) : undefined,
          line: entry.lineNumber,
          timestamp: new Date().toISOString(),
        });
      } else if (method === "Network.requestWillBeSent") {
        const reqId = String(params.requestId ?? randomUUID());
        const req = params.request as { url?: string; method?: string; headers?: Record<string, unknown> } | undefined;
        const redirectResp = params.redirectResponse as { url?: string } | undefined;
        const existing = store.pendingByRequestId.get(reqId);
        const entry: BrowserNetworkEntry = existing ?? {
          requestId: reqId,
          tabId,
          url: redactUrl(String(req?.url ?? "")),
          method: String(req?.method ?? "GET"),
          resourceType: typeof params.type === "string" ? params.type : undefined,
          requestHeaders: redactHeaders(req?.headers),
          redirectChain: [],
          startTime: Date.now(),
          timestamp: new Date().toISOString(),
        };
        if (redirectResp?.url) {
          entry.redirectChain = [...(entry.redirectChain ?? []), redactUrl(redirectResp.url)];
          entry.url = redactUrl(String(req?.url ?? entry.url));
        }
        store.pendingByRequestId.set(reqId, entry);
        if (!existing) pushNetwork(entry);
      } else if (method === "Network.responseReceived") {
        const reqId = String(params.requestId ?? "");
        const resp = params.response as { url?: string; status?: number; statusText?: string; mimeType?: string; headers?: Record<string, unknown> } | undefined;
        const entry = store.pendingByRequestId.get(reqId);
        if (entry && resp) {
          entry.status = resp.status;
          entry.statusText = resp.statusText;
          entry.mimeType = resp.mimeType;
          entry.responseHeaders = redactHeaders(resp.headers);
        }
      } else if (method === "Network.loadingFinished") {
        const reqId = String(params.requestId ?? "");
        const entry = store.pendingByRequestId.get(reqId);
        if (entry) {
          entry.durationMs = Math.max(0, Date.now() - entry.startTime);
          entry.encodedDataLength = typeof params.encodedDataLength === "number" ? params.encodedDataLength : undefined;
          store.pendingByRequestId.delete(reqId);
        }
      } else if (method === "Network.loadingFailed") {
        const reqId = String(params.requestId ?? "");
        const entry = store.pendingByRequestId.get(reqId);
        const reason = String(params.errorText ?? "loadingFailed");
        if (entry) {
          entry.durationMs = Math.max(0, Date.now() - entry.startTime);
          entry.failedReason = reason;
          store.pendingByRequestId.delete(reqId);
        } else {
          pushNetwork({
            requestId: reqId || randomUUID(),
            tabId,
            url: "",
            method: "FAIL",
            failedReason: reason,
            startTime: Date.now(),
            durationMs: 0,
            timestamp: new Date().toISOString(),
          });
        }
      } else if (method === "Overlay.inspectNodeRequested") {
        const backendNodeId = typeof params.backendNodeId === "number" ? params.backendNodeId : 0;
        if (backendNodeId > 0 && this.onInspectNodeRequestedCb) {
          this.onInspectNodeRequestedCb(tabId, backendNodeId);
        }
      }
    };

    const detachDebugger = () => {
      try {
        if (!wc.isDestroyed()) {
          wc.debugger.removeListener("message", onMessage);
          if (wc.debugger.isAttached()) wc.debugger.detach();
        }
      } catch {
        // Ignore cleanup errors on closed webcontents
      }
      store.attached = false;
      store.detachDebugger = undefined;
    };

    store.detachDebugger = detachDebugger;
    wc.debugger.on("message", onMessage);
    wc.once("destroyed", detachDebugger);

    await wc.debugger.sendCommand("Page.enable");
    await wc.debugger.sendCommand("Runtime.enable");
    await wc.debugger.sendCommand("Network.enable");
    await wc.debugger.sendCommand("Log.enable");
    await wc.debugger.sendCommand("DOM.enable");
    await wc.debugger.sendCommand("CSS.enable").catch(() => {});
    await wc.debugger.sendCommand("Overlay.enable").catch(() => {});
    await wc.debugger.sendCommand("Accessibility.enable").catch(() => {});
    await wc.debugger.sendCommand("Performance.enable").catch(() => {});
  }

  pushConsoleEntry(tabId: string, entry: BrowserConsoleEntry): void {
    const store = this.ensureStore(tabId);
    store.console.push(entry);
    if (store.console.length > MAX_CONSOLE) store.console.shift();
  }

  clearTabTelemetry(tabId: string): void {
    const store = this.telemetryByTab.get(tabId);
    if (!store) return;
    store.console = [];
    store.errors = [];
    store.network = [];
    store.pendingByRequestId.clear();
  }

  dropTab(tabId: string): void {
    const store = this.telemetryByTab.get(tabId);
    store?.detachDebugger?.();
    this.telemetryByTab.delete(tabId);
  }

  getConsole(tabId: string): BrowserConsoleEntry[] {
    return [...(this.telemetryByTab.get(tabId)?.console ?? [])];
  }

  getPageErrors(tabId: string): BrowserPageError[] {
    return [...(this.telemetryByTab.get(tabId)?.errors ?? [])];
  }

  getNetwork(tabId: string): BrowserNetworkEntry[] {
    return [...(this.telemetryByTab.get(tabId)?.network ?? [])];
  }

  async evaluate<T = unknown>(tabId: string, wc: WebContents, expression: string, userGesture = false): Promise<T> {
    await this.attach(tabId, wc);
    const res = (await wc.debugger.sendCommand("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture,
    })) as { result?: { value?: T; description?: string }; exceptionDetails?: { text?: string; exception?: { description?: string } } };
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || "Script evaluation failed");
    }
    return res.result?.value as T;
  }

  async sendCdp<T = Record<string, unknown>>(tabId: string, wc: WebContents, command: string, params?: Record<string, unknown>): Promise<T> {
    await this.attach(tabId, wc);
    if (command.startsWith("Input.")) {
      return this.runSyntheticInput(tabId, async () => (await wc.debugger.sendCommand(command, params)) as T);
    }
    return (await wc.debugger.sendCommand(command, params)) as T;
  }

  async dispatchMouseClick(tabId: string, wc: WebContents, x: number, y: number, button: "left" | "right" | "middle" = "left", clickCount = 1): Promise<void> {
    await this.attach(tabId, wc);
    await this.runSyntheticInput(tabId, () => dispatchCdpMouseClick(wc, x, y, button, clickCount));
  }

  async dispatchMouseWheel(tabId: string, wc: WebContents, x: number, y: number, deltaX: number, deltaY: number): Promise<void> {
    await this.attach(tabId, wc);
    await this.runSyntheticInput(tabId, () => dispatchCdpMouseWheel(wc, x, y, deltaX, deltaY));
  }

  async pressKey(tabId: string, wc: WebContents, rawCombo: string): Promise<void> {
    await this.attach(tabId, wc);
    await this.runSyntheticInput(tabId, () => dispatchCdpKeyCombo(wc, rawCombo));
  }
}
