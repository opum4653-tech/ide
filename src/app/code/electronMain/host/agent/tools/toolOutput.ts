/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Pattern adapted from OpenCode (`packages/core/src/tool-output.ts`):
 *  Copyright (c) 2025 opencode — Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import { mkdir, readdir, stat, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const MAX_TOOL_OUTPUT_LINES = 2_000;
export const MAX_TOOL_OUTPUT_CHARS = 32_000;
export const MAX_BULKY_TOOL_OUTPUT_LINES = 250;
export const MAX_BULKY_TOOL_OUTPUT_CHARS = 12_000;
export const TOOL_OUTPUT_RETENTION_MS = 7 * 24 * 60 * 60 * 1_000;
const TOOL_OUTPUT_DIR_NAME = "agent-tool-output";

/**
 * Compresses sequential line-number prefixes (`  123| code` or `  123: code`) so only
 * line 1 and every 10th line retain explicit line numbers (reducing cache/read tokens).
 */
export function compressSequentialLineAnchors(text: string): string {
  const lines = text.split("\n");
  if (lines.length < 15) return text;
  const linePrefixRe = /^(\s*)(\d+)([|:])(\s?)(.*)$/;
  let numberedCount = 0;
  for (const line of lines) {
    if (linePrefixRe.test(line)) numberedCount += 1;
  }
  if (numberedCount < 12) return text;
  let firstSeen = false;
  return lines
    .map((line) => {
      const m = linePrefixRe.exec(line);
      if (!m) return line;
      const lineNum = Number(m[2]);
      const sep = m[3];
      const sp = m[4];
      const body = m[5];
      if (!firstSeen) {
        firstSeen = true;
        return `L${lineNum}${sep}${sp}${body}`;
      }
      if (lineNum % 10 === 0) {
        return `L${lineNum}${sep}${sp}${body}`;
      }
      return body;
    })
    .join("\n");
}

let lastSweepAt = 0;

export function getToolOutputDirectory(baseDir = tmpdir()): string {
  return join(baseDir, TOOL_OUTPUT_DIR_NAME);
}

async function sweepExpiredOutputs(dir: string, now = Date.now()): Promise<void> {
  if (now - lastSweepAt < 60 * 60 * 1_000) return;
  lastSweepAt = now;
  try {
    const entries = await readdir(dir);
    await Promise.all(
      entries
        .filter((name) => /^tool_[a-f0-9-]+\.txt$/i.test(name))
        .map(async (name) => {
          const full = join(dir, name);
          const st = await stat(full).catch(() => null);
          if (st && now - st.mtimeMs > TOOL_OUTPUT_RETENTION_MS) {
            await unlink(full).catch(() => undefined);
          }
        }),
    );
  } catch {
    // Best-effort cleanup only
  }
}

export async function spillAndBoundToolOutput(
  text: string,
  options: {
    maxChars?: number;
    maxLines?: number;
    directory?: string;
    formatTruncated: (raw: string, limitChars: number) => string;
  },
): Promise<{ text: string; truncated: boolean; outputPath?: string }> {
  const maxChars = options.maxChars ?? MAX_TOOL_OUTPUT_CHARS;
  const maxLines = options.maxLines ?? MAX_TOOL_OUTPUT_LINES;
  const lineCount = text.length === 0 ? 0 : text.split("\n").length;

  if (text.length <= maxChars && lineCount <= maxLines) {
    return { text, truncated: false };
  }

  let effectiveLimit = maxChars;
  if (lineCount > maxLines && text.length <= maxChars) {
    let seen = 0;
    let cutoff = text.length;
    for (let i = 0; i < text.length; i += 1) {
      if (text.charCodeAt(i) === 10) {
        seen += 1;
        if (seen >= maxLines) {
          cutoff = i;
          break;
        }
      }
    }
    effectiveLimit = Math.max(400, Math.min(maxChars, cutoff));
  }

  const bounded = options.formatTruncated(text, effectiveLimit);
  const dir = options.directory ?? getToolOutputDirectory();
  let outputPath: string | undefined;
  let saveFailure: string | undefined;
  try {
    await mkdir(dir, { recursive: true });
    outputPath = join(dir, `tool_${randomUUID().replace(/-/g, "").slice(0, 12)}.txt`);
    await writeFile(outputPath, text, "utf8");
    void sweepExpiredOutputs(dir);
  } catch (err) {
    outputPath = undefined;
    saveFailure = err instanceof Error ? err.message : String(err);
  }

  const totalBytes = Buffer.byteLength(text, "utf8");
  const marker = outputPath
    ? `\n\n[output truncated (${lineCount} lines, ${totalBytes} bytes total); full output saved to ${outputPath} — use read or grep on this file to inspect omitted sections]`
    : `\n\n[output truncated (${lineCount} lines, ${totalBytes} bytes total); could not persist full output: ${saveFailure ?? "unknown error"}]`;

  return {
    text: `${bounded}${marker}`,
    truncated: true,
    ...(outputPath ? { outputPath } : {}),
  };
}
