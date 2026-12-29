/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Determines whether a URL points at a private / loopback / link-local address
 * that must be blocked to prevent SSRF (Server-Side Request Forgery).
 *
 * Extracted into its own module so tests can mock it in isolation while
 * keeping production SSRF protection intact.
 */
export function isBlockedPrivateHttpUrl(candidate: string): boolean {
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return true;
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    const checkHost = host.match(/^::ffff:(.+)$/i)?.[1] ?? host;
    return (
      checkHost === "localhost" ||
      checkHost.endsWith(".localhost") ||
      checkHost === "metadata.google.internal" ||
      checkHost === "::1" ||
      checkHost === "0.0.0.0" ||
      /^0x[0-9a-f]+$/i.test(checkHost) ||
      /^\d+$/.test(checkHost) ||
      /^(?:127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(checkHost) ||
      /^fe80:/i.test(checkHost) ||
      /^f[cd]/i.test(checkHost)
    );
  } catch {
    return true;
  }
}
