/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const HIGH_SIGNAL_LINE_RE = /(error\b|failed\b|exception\b|TS\d{4}:|ERR!|PASS\b|FAIL\b|✓|×|built in|exit code)/i;

export function condenseCommandOutput(raw: string, maxLines = 45): string {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter((l) => l.length > 0);
  if (lines.length <= maxLines) {
    return lines.join("\n");
  }
  const signals = lines.filter((l) => HIGH_SIGNAL_LINE_RE.test(l)).slice(-Math.floor(maxLines * 0.6));
  const tail = lines.slice(-Math.floor(maxLines * 0.4));
  const merged = [...new Set([...signals, ...tail])];
  return [`[... ${lines.length - merged.length} lines condensed ...]`, ...merged].join("\n");
}
