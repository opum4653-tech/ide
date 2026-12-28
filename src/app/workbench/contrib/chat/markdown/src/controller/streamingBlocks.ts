/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { marked, type Token } from "marked";

function isClosedFencedCodeToken(token: Token): token is Token & { type: "code"; lang?: string; text: string; raw: string } {
  if (token.type !== "code") return false;
  if ("codeBlockStyle" in token && token.codeBlockStyle === "indented") return false;
  const trimmed = token.raw.trimEnd();
  const lines = trimmed.split("\n");
  if (lines.length < 2) return false;
  const firstMatch = /^(```+|~~~+)/.exec(lines[0]!.trimStart());
  if (!firstMatch) return false;
  const fenceChar = firstMatch[1]![0] === "`" ? "`" : "~";
  const fenceLen = firstMatch[1]!.length;
  const closeRe = new RegExp(`^${fenceChar}{${fenceLen},}\\s*$`);
  return closeRe.test(lines[lines.length - 1]!.trimStart());
}

/**
 * Collects fenced code contents whose closing fence has arrived using the official `marked` GFM lexer.
 */
export function extractClosedFencedContents(
  source: string,
  languages: readonly string[],
): Set<string> {
  const targetLangs = new Set(languages.map((lang) => lang.toLowerCase()));
  const closed = new Set<string>();
  const tokens = marked.lexer(source, { gfm: true });
  marked.walkTokens(tokens, (token) => {
    if (!isClosedFencedCodeToken(token)) return;
    const lang = (token.lang ?? "").trim().toLowerCase().split(/\s+/)[0] ?? "";
    if (targetLangs.has(lang)) {
      closed.add(token.text);
    }
  });
  return closed;
}

export function extractClosedMermaidContents(source: string): Set<string> {
  return extractClosedFencedContents(source, ["mermaid"]);
}

export function extractClosedWidgetContents(source: string): Set<string> {
  return extractClosedFencedContents(source, ["widget", "generative-ui", "html-preview"]);
}

/**
 * Splits Markdown into independent top-level blocks using the official `marked.lexer` GFM tokenizer
 * so completed leading blocks stay memoized while only the active trailing block updates during streaming.
 */
export function splitStreamingMarkdownBlocks(source: string): string[] {
  if (!source) return [];
  const tokens = marked.lexer(source, { gfm: true });
  // Preserve single-tree rendering when link reference definitions or footnotes exist across blocks.
  if (tokens.some((token) => token.type === "def") || /\[\^[^\]]+\]/.test(source)) {
    return [source];
  }

  const blocks: string[] = [];
  for (const token of tokens) {
    if (token.type === "space") continue;
    const block = token.raw.replace(/\n+$/, "");
    if (block) blocks.push(block);
  }
  return blocks.length > 0 ? blocks : [source];
}
