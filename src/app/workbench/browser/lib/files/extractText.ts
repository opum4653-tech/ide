/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import escapeRegExp from "lodash/escapeRegExp";
import type { ChatMessage, ToolCallView } from "@app/ui-state/session-store";

export function extractPlainText(message: ChatMessage): string {
  const segs: string[] = [];
  for (const p of message.parts) {
    if (p.kind === "text") {
      segs.push(p.text);
    } else if (p.kind === "thought") {
      segs.push(p.text);
    } else if (p.kind === "file") {
      if (p.name) segs.push(p.name);
    } else if (p.kind === "tool_call") {
      segs.push(extractToolCallText(p.toolCall));
    }
  }
  return segs.join("\n");
}

export function extractToolCallText(tc: ToolCallView): string {
  const segs: string[] = [tc.title];
  for (const c of tc.content ?? []) {
    if (c.type === "command_output") {
      if (c.command) segs.push(c.command);
      if (c.output) segs.push(c.output);
    } else if (c.type === "text") {
      segs.push(c.text);
    } else if (c.type === "diff") {
      segs.push(c.diff.path);
    }
  }
  return segs.join("\n");
}

export interface HighlightSegment {
  text: string;
  hit: boolean;
}

export function highlightSegments(text: string, query: string): HighlightSegment[] {
  if (!query) return [{ text, hit: false }];
   
  const escaped = escapeRegExp(query);
  const re = new RegExp(escaped, "gi");
  const segs: HighlightSegment[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) segs.push({ text: text.slice(last, m.index), hit: false });
    segs.push({ text: m[0], hit: true });
    last = m.index + m[0].length;
     
    if (m[0].length === 0) re.lastIndex++;
  }
  if (last < text.length) segs.push({ text: text.slice(last), hit: false });
  return segs;
}

export function matchesQuery(text: string, query: string): boolean {
  if (!query) return false;
  return text.toLowerCase().includes(query.toLowerCase());
}
