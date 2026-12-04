/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const SENSITIVE_HEADER_NAMES = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "set-cookie2",
  "x-api-key",
  "x-auth-token",
  "x-access-token",
  "x-csrf-token",
  "x-xsrf-token",
  "api-key",
  "apikey",
]);

const SENSITIVE_KEY_PATTERN = /(pass(word|wd)?|secret|token|auth|session|sid|cookie|jwt|bearer|api[-_]?key|private[-_]?key|credential|credit|cvv|cvc|ssn)/i;
const SENSITIVE_VALUE_PATTERN = /^(Bearer\s+\S+|Basic\s+\S+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|sk-[A-Za-z0-9]{12,}|ghp_[A-Za-z0-9]{20,})$/;

const REDACTED = "[REDACTED]";

export function redactUrl(rawUrl: string): string {
  const input = String(rawUrl ?? "");
  if (!input) return "";
  try {
    const parsed = new URL(input);
    let changed = false;
    if (parsed.username || parsed.password) {
      parsed.username = parsed.username ? REDACTED : "";
      parsed.password = parsed.password ? REDACTED : "";
      changed = true;
    }
    for (const [key, val] of Array.from(parsed.searchParams.entries())) {
      if (SENSITIVE_KEY_PATTERN.test(key) || SENSITIVE_VALUE_PATTERN.test(val)) {
        parsed.searchParams.set(key, REDACTED);
        changed = true;
      }
    }
    return changed ? parsed.toString() : input;
  } catch {
    return input.replace(/((?:token|key|secret|password|auth)=)[^&\s]+/gi, `$1${REDACTED}`);
  }
}

export function redactHeaders(headers: Record<string, unknown> | undefined): Record<string, string> {
  if (!headers) return {};
  const result: Record<string, string> = {};
  for (const [key, rawVal] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    const valStr = Array.isArray(rawVal) ? rawVal.join(", ") : String(rawVal ?? "");
    if (SENSITIVE_HEADER_NAMES.has(lower) || SENSITIVE_KEY_PATTERN.test(lower) || SENSITIVE_VALUE_PATTERN.test(valStr.trim())) {
      result[key] = REDACTED;
    } else {
      result[key] = valStr.length > 400 ? `${valStr.slice(0, 400)}...` : valStr;
    }
  }
  return result;
}

export function redactText(raw: string, maxLength = 2_000): string {
  const clean = String(raw ?? "")
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, `$1${REDACTED}`)
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, REDACTED)
    .replace(/\b(sk-[A-Za-z0-9]{12,}|ghp_[A-Za-z0-9]{20,})\b/g, REDACTED)
    .replace(/((?:password|secret|api[-_]?key|token)\s*[:=]\s*["']?)[^\s"',;}]+/gi, `$1${REDACTED}`);
  return clean.length > maxLength ? `${clean.slice(0, maxLength)}...` : clean;
}

export function redactStorageEntries(
  entries: Array<{ key: string; value: string }>,
): Array<{ key: string; value: string; redacted: boolean }> {
  return entries.map((item) => {
    const sensitive = SENSITIVE_KEY_PATTERN.test(item.key) || SENSITIVE_VALUE_PATTERN.test(item.value.trim());
    return {
      key: item.key,
      value: sensitive ? REDACTED : redactText(item.value, 500),
      redacted: sensitive,
    };
  });
}

export function redactCookieList(
  cookies: Array<{
    name: string;
    domain?: string;
    path?: string;
    httpOnly?: boolean;
    secure?: boolean;
    sameSite?: string;
    expirationDate?: number;
  }>,
): Array<{
  name: string;
  value: string;
  domain?: string;
  path?: string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: string;
  expirationDate?: number;
}> {
  return cookies.map((cookie) => ({
    name: cookie.name,
    value: REDACTED,
    domain: cookie.domain,
    path: cookie.path,
    httpOnly: cookie.httpOnly,
    secure: cookie.secure,
    sameSite: cookie.sameSite,
    expirationDate: cookie.expirationDate,
  }));
}
