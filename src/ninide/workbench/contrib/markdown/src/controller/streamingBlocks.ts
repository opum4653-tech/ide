/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const MD_LIST_LINE_RE = /^(?:[-*+]|\d+[.)])\s+/;

export function extractClosedMermaidContents(source: string): Set<string> {
  const closed = new Set<string>();
  const lines = source.split("\n");
  let openChar = "";
  let openLen = 0;
  let isMermaid = false;
  let buf: string[] = [];

  for (const raw of lines) {
    const trimmed = raw.trimStart();
    if (!openChar) {
      const m = /^(```+|~~~+)\s*([A-Za-z0-9_+-]*)/.exec(trimmed);
      if (m) {
        openChar = m[1][0]!;
        openLen = m[1].length;
        isMermaid = (m[2] ?? "").toLowerCase() === "mermaid";
        buf = [];
      }
      continue;
    }
    const closeRe = new RegExp(`^${openChar === "`" ? "`" : "~"}{${openLen},}\\s*$`);
    if (closeRe.test(trimmed)) {
      if (isMermaid) closed.add(buf.join("\n"));
      openChar = "";
      isMermaid = false;
      buf = [];
    } else if (isMermaid) {
      buf.push(raw);
    }
  }
  return closed;
}

export function splitStreamingMarkdownBlocks(source: string): string[] {
  const lines = source.split("\n");
  const blocks: string[] = [];
  let current: string[] = [];
  let inFence = false;
  let fenceChar = "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const trimmed = line.trimStart();
    if (trimmed.startsWith("```") || trimmed.startsWith("~~~")) {
      const ch = trimmed[0]!;
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
      } else if (ch === fenceChar) {
        inFence = false;
        fenceChar = "";
      }
    }
    if (!inFence && line.trim() === "" && current.length > 0) {
      const lastNonEmpty = [...current].reverse().find((l) => l.trim().length > 0)?.trimStart() ?? "";
      let nextNonEmpty = "";
      let nextRaw = "";
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j]!.trim().length > 0) {
          nextRaw = lines[j]!;
          nextNonEmpty = lines[j]!.trimStart();
          break;
        }
      }
      const inLooseList =
        (MD_LIST_LINE_RE.test(lastNonEmpty) || /^\s{2,}/.test(current[current.length - 1] ?? "")) &&
        (MD_LIST_LINE_RE.test(nextNonEmpty) || /^\s{2,}|\t/.test(nextRaw));
      const inBlockquote = lastNonEmpty.startsWith(">") && nextNonEmpty.startsWith(">");
      const inTable = lastNonEmpty.startsWith("|") && nextNonEmpty.startsWith("|");
      if (!inLooseList && !inBlockquote && !inTable) {
        blocks.push(current.join("\n"));
        current = [];
        continue;
      }
    }
    current.push(line);
  }
  if (current.length > 0) {
    blocks.push(current.join("\n"));
  }
  return blocks;
}
