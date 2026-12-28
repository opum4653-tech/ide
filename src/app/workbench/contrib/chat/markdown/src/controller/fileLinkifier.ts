/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const FENCE_RE = /^(\s*)(`{3,}|~{3,})(.*)$/;
const LEADING_FILEPATH_COMMENT_RE = /^\s*(?:\/\/|#|\/\*|--)\s*filepath:\s*([^\r\n*]+?)(?:\s*\*\/)?\s*$/i;

// Matches bare workspace-style paths like src/foo/bar.ts, packages/a/b.tsx#L12-25, ./utils.js:10:2
const BARE_PATH_RE =
  /(^|[\s(])((?:\.\.?\/|(?:src|packages|crates|scripts|extensions|apps|services|docs|build)\/)[A-Za-z0-9_.\-\/]+\.[A-Za-z0-9]{1,8}(?::(\d+)(?::\d+)?)?(?:#L(\d+)(?:-L?(\d+))?)?)/g;

/**
 * Strips redundant leading `// filepath: ...` / `# filepath: ...` comments inside fenced code blocks
 * (matching VS Code Copilot Chat's CodeBlockTrackingChatResponseStream).
 */
export function stripCodeBlockFilepathComments(source: string): string {
  if (!source.includes("```") && !source.includes("~~~")) return source;
  const lines = source.split("\n");
  const out: string[] = [];
  let inFence = false;
  let fenceChar = "";
  let justOpenedFence = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fenceMatch = line.match(FENCE_RE);
    if (fenceMatch) {
      const marker = fenceMatch[2]!;
      const ch = marker[0]!;
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
        justOpenedFence = true;
      } else if (ch === fenceChar) {
        inFence = false;
        fenceChar = "";
        justOpenedFence = false;
      }
      out.push(line);
      continue;
    }

    if (inFence && justOpenedFence) {
      justOpenedFence = false;
      if (LEADING_FILEPATH_COMMENT_RE.test(line)) {
        continue;
      }
    }
    out.push(line);
  }
  return out.join("\n");
}

function linkifyLineOutsideInlineCode(line: string): string {
  // Split by existing markdown links `[text](url)` or inline code `` `...` `` so we never double-link
  const segments = line.split(/(`[^`\n]+`|\[[^\]]+\]\([^)]+\))/g);
  for (let i = 0; i < segments.length; i++) {
    if (i % 2 === 1) continue; // skip inline code and existing markdown links
    segments[i] = segments[i]!.replace(
      BARE_PATH_RE,
      (full, prefix: string, rawPath: string, colonLine?: string, hashLine?: string, hashEndLine?: string) => {
        if (/^https?:\/\//i.test(rawPath)) return full;
        const cleanPath = rawPath.replace(/:\d+(?::\d+)?$/, "").replace(/#L\d+(?:-L?\d+)?$/, "");
        const lineNum = hashLine ?? colonLine;
        const target = lineNum
          ? hashEndLine
            ? `${cleanPath}#L${lineNum}-${hashEndLine}`
            : `${cleanPath}#L${lineNum}`
          : cleanPath;
        const shortLabel = rawPath.split(/[\\/]/).pop() || rawPath;
        return `${prefix}[${shortLabel}](${target})`;
      },
    );
  }
  return segments.join("");
}

/**
 * Linkifies bare workspace file paths (`src/...`, `packages/...`, `./...`) outside fenced code blocks
 * and existing Markdown links into clickable `[path](path#Lline)` references.
 */
export function linkifyMarkdownPaths(source: string): string {
  if (!source) return source;
  const lines = source.split("\n");
  let inFence = false;
  let fenceChar = "";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const fenceMatch = line.match(FENCE_RE);
    if (fenceMatch) {
      const ch = fenceMatch[2]![0]!;
      if (!inFence) {
        inFence = true;
        fenceChar = ch;
      } else if (ch === fenceChar) {
        inFence = false;
        fenceChar = "";
      }
      continue;
    }
    if (inFence) continue;
    lines[i] = linkifyLineOutsideInlineCode(line);
  }
  return lines.join("\n");
}
