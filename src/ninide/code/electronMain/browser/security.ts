/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import type {
  BrowserConfirmationDecision,
  BrowserConfirmationRequest,
  BrowserSearchEngine,
  BrowserSettings,
} from "./types";

const BLOCKED_SCHEMES = new Set([
  "file:",
  "javascript:",
  "data:",
  "vbscript:",
  "electron:",
  "chrome:",
  "chrome-extension:",
  "chrome-search:",
  "devtools:",
  "view-source:",
  "filesystem:",
]);

export function extractOrigin(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.origin.toLowerCase();
    }
    return parsed.protocol.toLowerCase();
  } catch {
    return "";
  }
}

export function validateNavigationUrl(
  rawInput: string,
  searchEngine: BrowserSearchEngine = "duckduckgo",
): { ok: true; url: string; origin: string } | { ok: false; error: string } {
  const trimmed = String(rawInput ?? "").trim();
  if (!trimmed || trimmed === "about:blank") {
    return { ok: true, url: "about:blank", origin: "about:" };
  }

  let candidate = trimmed;
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(\/.*|\?.*|#.*)?$/i.test(trimmed)) {
    candidate = `http://${trimmed}`;
  } else {
    const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$/.exec(trimmed);
    if (schemeMatch) {
      const scheme = `${schemeMatch[1].toLowerCase()}:`;
      if (BLOCKED_SCHEMES.has(scheme)) {
        return { ok: false, error: `Blocked unsafe URL scheme: ${scheme}` };
      }
      if (scheme !== "http:" && scheme !== "https:") {
        return { ok: false, error: `Unsupported protocol: ${scheme}. Only http:// and https:// are permitted.` };
      }
    } else if (!/\s/.test(trimmed) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed)) {
      candidate = `https://${trimmed}`;
    } else {
      const query = encodeURIComponent(trimmed);
      if (searchEngine === "google") candidate = `https://www.google.com/search?q=${query}`;
      else if (searchEngine === "bing") candidate = `https://www.bing.com/search?q=${query}`;
      else candidate = `https://duckduckgo.com/?q=${query}`;
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: `Disallowed protocol: ${parsed.protocol}` };
    }
    return { ok: true, url: parsed.toString(), origin: parsed.origin.toLowerCase() };
  } catch {
    return { ok: false, error: `Invalid URL: ${trimmed}` };
  }
}

export function isOriginAllowed(
  url: string,
  settings: BrowserSettings,
  sessionAllowedOrigins: ReadonlySet<string>,
): { allowed: boolean; needsPrompt: boolean; origin: string } {
  if (!url || url === "about:blank") return { allowed: true, needsPrompt: false, origin: "about:" };
  const origin = extractOrigin(url);
  if (!origin) return { allowed: false, needsPrompt: false, origin: "" };
  const normalizedBlocked = new Set(settings.blockedOrigins.map((o) => o.toLowerCase()));
  if (normalizedBlocked.has(origin)) {
    return { allowed: false, needsPrompt: false, origin };
  }
  const normalizedAllowed = new Set(settings.allowedOrigins.map((o) => o.toLowerCase()));
  const isLoopback = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(origin);
  if (!settings.strictOriginPrompt || isLoopback || normalizedAllowed.has(origin) || sessionAllowedOrigins.has(origin)) {
    return { allowed: true, needsPrompt: false, origin };
  }
  return { allowed: true, needsPrompt: true, origin };
}

export function detectHumanGate(signals: {
  url: string;
  title: string;
  textExcerpt: string;
  hasCaptchaFrame?: boolean;
  hasPaymentForm?: boolean;
  hasOtpForm?: boolean;
}): string | null {
  const hay = `${signals.title}\n${signals.textExcerpt}\n${signals.url}`.toLowerCase();
  if (
    signals.hasCaptchaFrame ||
    /recaptcha|hcaptcha|cf-turnstile|challenges\.cloudflare\.com|verify you are human|complete the security check|i am not a robot/i.test(hay)
  ) {
    return "Human verification / CAPTCHA detected. Take over manually in the browser panel to proceed.";
  }
  if (signals.hasPaymentForm || /(checkout|payment method|credit card|cvv|billing info|place your order)/i.test(signals.url + " " + signals.title)) {
    return "Payment / checkout flow detected. Explicit user confirmation and takeover required.";
  }
  if (signals.hasOtpForm) {
    return "Two-factor / OTP authentication challenge detected. User must complete authentication directly.";
  }
  return null;
}

export type ConfirmationEmitter = (request: BrowserConfirmationRequest) => boolean;

export class BrowserConfirmationGate {
  private readonly pending = new Map<string, { resolve: (decision: BrowserConfirmationDecision) => void; timer: ReturnType<typeof setTimeout> }>();
  private testOverride: ((req: BrowserConfirmationRequest) => Promise<BrowserConfirmationDecision>) | null = null;

  setOverrideForTest(handler: ((req: BrowserConfirmationRequest) => Promise<BrowserConfirmationDecision>) | null): void {
    this.testOverride = handler;
  }

  async requestConfirmation(
    emitToUi: ConfirmationEmitter,
    input: Omit<BrowserConfirmationRequest, "requestId">,
    timeoutMs = 120_000,
  ): Promise<BrowserConfirmationDecision> {
    const request: BrowserConfirmationRequest = {
      ...input,
      requestId: randomUUID(),
    };
    if (this.testOverride) {
      return this.testOverride(request);
    }
    const dispatched = emitToUi(request);
    if (!dispatched) {
      return { approved: false };
    }
    return new Promise<BrowserConfirmationDecision>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(request.requestId);
        resolve({ approved: false });
      }, timeoutMs);
      this.pending.set(request.requestId, { resolve, timer });
    });
  }

  resolveRequest(requestId: string, decision: BrowserConfirmationDecision): boolean {
    const entry = this.pending.get(requestId);
    if (!entry) return false;
    clearTimeout(entry.timer);
    this.pending.delete(requestId);
    entry.resolve(decision);
    return true;
  }

  cancelAll(): void {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      this.pending.delete(id);
      entry.resolve({ approved: false });
    }
  }
}
