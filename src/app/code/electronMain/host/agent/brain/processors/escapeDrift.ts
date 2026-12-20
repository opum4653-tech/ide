/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Nous Research Hermes Agent (`tools/escape_drift_autocorrect.py` & `agent/auxiliary_rate_limit_backoff.py`):
 *  Copyright (c) 2025 Nous Research — MIT License.
 *--------------------------------------------------------------------------------------------*/

/**
 * Repairs common escaped-newline/quote drift produced by smaller LLMs inside tool string arguments
 * (e.g., literal "\\n" when multi-line code or regex was double-escaped) only when safe and unambiguous.
 */
export function normalizeEscapedSnippet(raw: string): string {
  if (!raw.includes("\\n") && !raw.includes("\\t")) return raw;
  // Only unescape when the string has zero actual newlines and clearly represents escaped source lines
  if (!raw.includes("\n") && /(?:\\n){2,}|\\n\s*(?:import|export|const|let|function|return)\b/.test(raw)) {
    return raw.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n").replace(/\\t/g, "\t");
  }
  return raw;
}

export function parseRetryAfterHeaderMs(headerValue: string | null | undefined, maxCapMs = 60_000, nowMs = Date.now()): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.ceil(seconds * 1000), maxCapMs);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    const delta = dateMs - nowMs;
    return delta > 0 ? Math.min(Math.ceil(delta), maxCapMs) : 0;
  }
  return null;
}
