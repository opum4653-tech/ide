/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { WebContents } from "electron";
import { randomUUID } from "node:crypto";
import type { BrowserCdpBridge } from "./cdp";
import { redactText, redactUrl } from "./redaction";
import type { BrowserResponseBodyResult } from "./types";

export async function getNetworkResponseBodySafe(
  cdp: BrowserCdpBridge,
  tabId: string,
  wc: WebContents,
  requestId: string,
  mimeType?: string,
): Promise<BrowserResponseBodyResult> {
  await cdp.attach(tabId, wc);
  const raw = await cdp.sendCdp<{ body?: string; base64Encoded?: boolean }>(tabId, wc, "Network.getResponseBody", {
    requestId,
  });
  const encoded = Boolean(raw.base64Encoded);
  let text = raw.body ?? "";
  let stillBase64 = encoded;
  const isTextLike = !mimeType || /json|javascript|ecmascript|xml|html|css|svg|text\//i.test(mimeType);
  if (encoded && isTextLike && text) {
    text = Buffer.from(text, "base64").toString("utf8");
    stillBase64 = false;
  }
  const truncated = text.length > 16_000;
  const body = stillBase64 ? text.slice(0, 16_000) : redactText(text, 16_000);
  return {
    requestId,
    tabId,
    body,
    base64Encoded: stillBase64,
    truncated,
    mimeType,
  };
}

export async function evalConsoleRepl(
  cdp: BrowserCdpBridge,
  tabId: string,
  wc: WebContents,
  expression: string,
): Promise<{ ok: boolean; output: string; isError: boolean }> {
  const expr = String(expression ?? "").trim();
  if (!expr) throw new Error("Expression is required");
  await cdp.attach(tabId, wc);
  cdp.pushConsoleEntry(tabId, {
    id: randomUUID(),
    tabId,
    level: "info",
    text: redactText(`> ${expr}`, 400),
    timestamp: new Date().toISOString(),
  });

  const evalRes = await cdp.sendCdp<{
    result?: { type?: string; value?: unknown; description?: string; objectId?: string };
    exceptionDetails?: { text?: string; exception?: { description?: string } };
  }>(tabId, wc, "Runtime.evaluate", {
    expression: expr,
    includeCommandLineAPI: true,
    generatePreview: true,
    returnByValue: false,
    awaitPromise: true,
    userGesture: true,
  });

  if (evalRes.exceptionDetails) {
    const errText = redactText(
      evalRes.exceptionDetails.exception?.description || evalRes.exceptionDetails.text || "Uncaught evaluation error",
      1_600,
    );
    cdp.pushConsoleEntry(tabId, {
      id: randomUUID(),
      tabId,
      level: "error",
      text: errText,
      timestamp: new Date().toISOString(),
    });
    return { ok: false, output: errText, isError: true };
  }

  let formatted = "";
  const obj = evalRes.result;
  if (!obj) {
    formatted = "undefined";
  } else if ("value" in obj) {
    formatted = typeof obj.value === "string" ? obj.value : JSON.stringify(obj.value, null, 2) ?? String(obj.value);
  } else if (obj.objectId) {
    try {
      const ser = await cdp.sendCdp<{ result?: { value?: string } }>(tabId, wc, "Runtime.callFunctionOn", {
        objectId: obj.objectId,
        returnByValue: true,
        functionDeclaration: `function() {
          if (this instanceof Element) return '<' + this.tagName.toLowerCase() + (this.id ? '#' + this.id : '') + '>';
          try { return JSON.stringify(this, null, 2); } catch { return String(this); }
        }`,
      });
      formatted = ser.result?.value ?? obj.description ?? `[${obj.type ?? "object"}]`;
    } finally {
      await cdp.sendCdp(tabId, wc, "Runtime.releaseObject", { objectId: obj.objectId }).catch(() => {});
    }
  } else {
    formatted = obj.description ?? obj.type ?? "undefined";
  }

  const safeOutput = redactText(formatted, 4_000);
  cdp.pushConsoleEntry(tabId, {
    id: randomUUID(),
    tabId,
    level: "log",
    text: `< ${safeOutput}`,
    timestamp: new Date().toISOString(),
  });
  return { ok: true, output: safeOutput, isError: false };
}

export async function mutateWebStorage(
  cdp: BrowserCdpBridge,
  tabId: string,
  wc: WebContents,
  params: { kind: "local" | "session"; action: "set" | "remove" | "clear"; key?: string; value?: string },
): Promise<{ ok: boolean; kind: "local" | "session"; action: string }> {
  await cdp.attach(tabId, wc);
  const storeName = params.kind === "session" ? "sessionStorage" : "localStorage";
  if (params.action === "clear") {
    await cdp.evaluate(tabId, wc, `window.${storeName}.clear(); true;`);
  } else if (params.action === "remove") {
    if (!params.key) throw new Error("'key' is required for remove action");
    await cdp.evaluate(tabId, wc, `window.${storeName}.removeItem(${JSON.stringify(params.key)}); true;`);
  } else {
    if (!params.key) throw new Error("'key' is required for set action");
    await cdp.evaluate(
      tabId,
      wc,
      `window.${storeName}.setItem(${JSON.stringify(params.key)}, ${JSON.stringify(params.value ?? "")}); true;`,
    );
  }
  return { ok: true, kind: params.kind, action: params.action };
}

export async function clearOriginSiteDataCdp(
  cdp: BrowserCdpBridge,
  tabId: string,
  wc: WebContents,
  targetOrigin?: string,
): Promise<{ ok: boolean; origin: string }> {
  await cdp.attach(tabId, wc);
  const resolved = targetOrigin || redactUrl(wc.getURL());
  const origin = (() => {
    try {
      const u = new URL(resolved);
      return u.origin;
    } catch {
      return resolved;
    }
  })();
  if (!/^https?:\/\//i.test(origin)) {
    throw new Error("Valid http/https origin required to clear site data");
  }
  await cdp.sendCdp(tabId, wc, "Storage.clearDataForOrigin", {
    origin,
    storageTypes: "cookies,local_storage,session_storage,indexeddb,cache_storage,service_workers",
  });
  return { ok: true, origin };
}
