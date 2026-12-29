/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { LinkifyIt } from "linkify-it";
import type { JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";

const linkify = new LinkifyIt();
const SAFE_PROTOCOLS = new Set(["http:", "https:"]);
const MARKDOWN_LINK_RE = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;

export function parseSafeHttpUrl(raw: string): URL | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (!SAFE_PROTOCOLS.has(url.protocol)) return null;
    if (!url.hostname) return null;
    return url;
  } catch {
    return null;
  }
}

export function isSafeHttpUrl(raw: string): boolean {
  return parseSafeHttpUrl(raw) !== null;
}

/**
 * Derives a direct origin favicon URL without forwarding typed domains to a third-party proxy.
 */
export function getFaviconUrl(href: string): string | null {
  const parsed = parseSafeHttpUrl(href);
  if (!parsed) return null;
  return `${parsed.origin}/favicon.ico`;
}

export function getUrlHost(href: string): string | null {
  return parseSafeHttpUrl(href)?.hostname ?? null;
}

export interface TextLinkSpan {
  start: number;
  end: number;
  text: string;
  href: string;
}

export function findUrlSpans(text: string): TextLinkSpan[] {
  const matches = linkify.match(text);
  if (!matches) return [];
  const spans: TextLinkSpan[] = [];
  for (const m of matches) {
    if (!isSafeHttpUrl(m.url)) continue;
    spans.push({
      start: m.index,
      end: m.lastIndex,
      text: m.raw,
      href: m.url,
    });
  }
  return spans;
}

function inlineNodesFromPlainText(segment: string): JSONContent[] {
  if (!segment) return [];
  const out: JSONContent[] = [];
  const spans = findUrlSpans(segment);
  let cursor = 0;
  for (const span of spans) {
    if (span.start > cursor) {
      out.push({ type: "text", text: segment.slice(cursor, span.start) });
    }
    out.push({
      type: "text",
      text: span.text,
      marks: [{ type: "link", attrs: { href: span.href } }],
    });
    cursor = span.end;
  }
  if (cursor < segment.length) {
    out.push({ type: "text", text: segment.slice(cursor) });
  }
  return out;
}

function inlineNodesFromLine(line: string): JSONContent[] {
  if (!line) return [];
  const out: JSONContent[] = [];
  let cursor = 0;
  MARKDOWN_LINK_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MARKDOWN_LINK_RE.exec(line)) !== null) {
    const start = match.index;
    const label = match[1]!;
    const href = match[2]!;
    if (start > cursor) {
      out.push(...inlineNodesFromPlainText(line.slice(cursor, start)));
    }
    if (isSafeHttpUrl(href)) {
      out.push({
        type: "text",
        text: label,
        marks: [{ type: "link", attrs: { href } }],
      });
    } else {
      out.push({ type: "text", text: match[0] });
    }
    cursor = start + match[0].length;
  }
  if (cursor < line.length) {
    out.push(...inlineNodesFromPlainText(line.slice(cursor)));
  }
  return out;
}

/**
 * Converts plain text (including bare URLs and `[label](url)` links) into a headless Tiptap doc.
 */
export function textToComposerDoc(raw: string): JSONContent {
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const content: JSONContent[] = lines.map((line) => {
    const inline = inlineNodesFromLine(line);
    return inline.length > 0 ? { type: "paragraph", content: inline } : { type: "paragraph" };
  });
  return { type: "doc", content };
}

/**
 * Serializes a composer ProseMirror document back to plain text / Markdown links.
 * - Bare link where display text === href stays as plain URL.
 * - Renamed link where display text !== href serializes as `[displayText](href)`.
 */
export function serializeComposerDoc(doc: ProseMirrorNode): string {
  const lines: string[] = [];
  doc.forEach((block) => {
    let line = "";
    block.forEach((node) => {
      if (node.isText) {
        const text = node.text ?? "";
        const linkMark = node.marks.find((m) => m.type.name === "link");
        const href = typeof linkMark?.attrs?.href === "string" ? linkMark.attrs.href : null;
        if (href && isSafeHttpUrl(href) && text.trim() !== "" && text.trim() !== href.trim()) {
          line += `[${text}](${href})`;
        } else {
          line += text;
        }
      } else if (node.type.name === "hardBreak") {
        line += "\n";
      }
    });
    lines.push(line);
  });
  return lines.join("\n");
}
