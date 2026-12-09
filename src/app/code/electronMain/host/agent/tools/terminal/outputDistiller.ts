/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export const NON_INTERACTIVE_ENV: Readonly<Record<string, string>> = {
  CI: "1",
  GIT_TERMINAL_PROMPT: "0",
  GIT_PAGER: "cat",
  PAGER: "cat",
  LESS: "-FRX",
  DEBIAN_FRONTEND: "noninteractive",
  FORCE_COLOR: "0",
  NO_COLOR: "1",
  TERM: "dumb",
};

const ANSI_CSI_RE = /\x1B\[[0-?]*[ -/]*[@-~]/g;
const ANSI_OSC_RE = /\x1B\][^\x07]*(?:\x07|\x1B\\)/g;
const ANSI_SINGLE_RE = /\x1B[@-Z\\-_]/g;

const ERROR_OR_TRACE_RE =
  /(error\s+ts\d+:|typeerror:|referenceerror:|syntaxerror:|rangeerror:|assertionerror|^\s*FAIL\b|\bERR!|\bFATAL\b|\bpanic:|\btraceback\b|\bexception:|\bfailed\b|^\s*at\s+\S+|:\d+:\d+\s*-\s*error\b)/i;

export interface PromptStallDetection {
  stalled: boolean;
  promptKind?: "confirmation" | "credentials" | "pager" | "wizard";
  matchedLine?: string;
}

export function stripAnsi(raw: string): string {
  if (!raw) return "";
  const cleaned = raw
    .replace(ANSI_OSC_RE, "")
    .replace(ANSI_CSI_RE, "")
    .replace(ANSI_SINGLE_RE, "");

  // Normalize CR-only progress spinner lines inside each LF line
  return cleaned
    .split("\n")
    .map((line) => {
      const noTrailingCr = line.replace(/\r+$/u, "");
      const segments = noTrailingCr.split("\r");
      return segments[segments.length - 1] ?? "";
    })
    .join("\n");
}

export function detectInteractivePromptStall(rawOutput: string): PromptStallDetection {
  const clean = stripAnsi(rawOutput);
  const nonEmptyLines = clean
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  if (nonEmptyLines.length === 0) return { stalled: false };

  const lastLine = (nonEmptyLines[nonEmptyLines.length - 1] ?? "").trim();

  if (/(\[[yYnN]\/[nNyY]\]|\(yes\/no(?:\s*\/\s*\[?[a-z]+\]?)?\)|continue\?\s*$)/i.test(lastLine)) {
    return { stalled: true, promptKind: "confirmation", matchedLine: lastLine };
  }
  if (/^(?:password|passphrase|enter\s+pin|enter\s+passphrase|username(?:\s+for)?)\b.*:\s*$/i.test(lastLine)) {
    return { stalled: true, promptKind: "credentials", matchedLine: lastLine };
  }
  if (/^(?:--More--|\(END\)|press\s+any\s+key\s+to\s+continue.*|:\s*$)/i.test(lastLine)) {
    return { stalled: true, promptKind: "pager", matchedLine: lastLine };
  }
  if (/^(?:❯|›|\?)\s+.*(?:select|choose|pick|enter)\b/i.test(lastLine)) {
    return { stalled: true, promptKind: "wizard", matchedLine: lastLine };
  }

  return { stalled: false };
}

export function distillTerminalOutput(
  rawOutput: string,
  options: { maxChars?: number; headLines?: number; tailLines?: number } = {},
): string {
  const clean = stripAnsi(rawOutput);
  const maxChars = Math.max(400, options.maxChars ?? 6_000);
  if (clean.length <= maxChars) return clean;

  const headCount = options.headLines ?? 15;
  const tailCount = options.tailLines ?? 35;
  const lines = clean.split("\n");

  if (lines.length <= headCount + tailCount) {
    const keepHead = Math.floor(maxChars * 0.25);
    const keepTail = maxChars - keepHead - 40;
    return `${clean.slice(0, keepHead)}\n... [truncated middle ${clean.length - maxChars} chars] ...\n${clean.slice(-keepTail)}`;
  }

  const headIndices = new Set<number>();
  const diagIndices = new Set<number>();
  const tailIndices = new Set<number>();

  for (let i = 0; i < Math.min(headCount, lines.length); i += 1) {
    headIndices.add(i);
  }
  for (let i = Math.max(0, lines.length - tailCount); i < lines.length; i += 1) {
    tailIndices.add(i);
  }
  for (let i = headCount; i < Math.max(headCount, lines.length - tailCount); i += 1) {
    const line = lines[i] ?? "";
    if (ERROR_OR_TRACE_RE.test(line)) {
      for (let ctxIdx = Math.max(headCount, i - 1); ctxIdx <= Math.min(lines.length - tailCount - 1, i + 2); ctxIdx += 1) {
        diagIndices.add(ctxIdx);
      }
    }
  }

  const keepSet = new Set<number>([...headIndices, ...diagIndices, ...tailIndices]);
  const out: string[] = [];
  let omittedRun = 0;

  const flushOmitted = () => {
    if (omittedRun > 0) {
      out.push(`... [${omittedRun} non-error log lines collapsed] ...`);
      omittedRun = 0;
    }
  };

  for (let i = 0; i < lines.length; i += 1) {
    if (keepSet.has(i)) {
      flushOmitted();
      out.push(lines[i] ?? "");
    } else {
      omittedRun += 1;
    }
  }
  flushOmitted();

  const assembled = out.join("\n");
  if (assembled.length <= maxChars) return assembled;
  return assembled.slice(-maxChars);
}

export function buildNonInteractiveProcessEnv(extra?: Record<string, string>): NodeJS.ProcessEnv {
  return {
    ...process.env,
    ...NON_INTERACTIVE_ENV,
    ...(extra ?? {}),
  };
}
