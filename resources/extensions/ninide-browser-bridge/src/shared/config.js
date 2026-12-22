/* Default bridge connection settings shared by the extension background worker and popup.
 * Keep DEFAULT_PORT and DEFAULT_TOKEN in sync with src/app/code/electronMain/browser/external/bridgeStore.ts. */

export const DEFAULT_PORT = 47823;
export const DEFAULT_TOKEN = "ninide-bridge-local-9f4c2e7a1b8d6c3e5a0f7b2d4c9e1a6b";
export const RECONNECT_DELAY_MS = 2000;

export function normalizePort(raw) {
  const port = Number(raw);
  return Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_PORT;
}

export function normalizeToken(raw) {
  const token = String(raw ?? "").trim();
  return token || DEFAULT_TOKEN;
}

export function normalizeConfig(raw) {
  const input = raw && typeof raw === "object" ? raw : {};
  return {
    port: normalizePort(input.port),
    token: normalizeToken(input.token),
  };
}

export function isHttpUrl(raw) {
  return /^https?:\/\//i.test(String(raw ?? "").trim());
}

export function requireHttpUrl(raw) {
  const value = String(raw ?? "").trim();
  if (!isHttpUrl(value)) {
    throw new Error("Only http:// and https:// URLs are allowed.");
  }
  return value;
}

export function requireSelector(params) {
  if (params && params.selector) return String(params.selector);
  if (params && params.ref !== undefined && params.ref !== null && String(params.ref) !== "") {
    return '[data-ninide-ref="' + String(params.ref).replace(/"/g, '\\"') + '"]';
  }
  throw new Error("Pass 'ref' from browser_snapshot or a CSS 'selector'.");
}
