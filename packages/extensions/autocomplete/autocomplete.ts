/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ScopedModelCall } from "../inlineedit/inlineedit";

export interface InlineCompletionRequest {
  path: string;
  language: string;
  content: string;
  cursorLine: number;
  cursorColumn: number;
}

const PREFIX_WINDOW_LINES = 55;
const SUFFIX_WINDOW_LINES = 20;

export function buildInlineCompletionPrompt(req: InlineCompletionRequest): {
  systemPrompt: string;
  userPrompt: string;
} {
  const lines = req.content.replace(/\r\n/g, "\n").split("\n");
  const lineIdx = Math.max(0, Math.min(lines.length - 1, (req.cursorLine || 1) - 1));
  const curLine = lines[lineIdx] ?? "";
  const colIdx = Math.max(0, Math.min(curLine.length, (req.cursorColumn || 1) - 1));

  const beforeCursorLines = lines.slice(Math.max(0, lineIdx - PREFIX_WINDOW_LINES), lineIdx);
  const prefix = [...beforeCursorLines, curLine.slice(0, colIdx)].join("\n");

  const afterCursorLines = lines.slice(lineIdx + 1, lineIdx + 1 + SUFFIX_WINDOW_LINES);
  const suffix = [curLine.slice(colIdx), ...afterCursorLines].join("\n");

  const systemPrompt =
    "You are a fast fill-in-the-middle code completion engine. Output ONLY the missing code to insert at <cursor>. Never wrap output in markdown fences or commentary.";
  const userPrompt = [
    `File: ${req.path} (${req.language || "plaintext"})`,
    `<prefix>\n${prefix}\n</prefix>`,
    `<cursor />`,
    `<suffix>\n${suffix}\n</suffix>`,
  ].join("\n");

  return { systemPrompt, userPrompt };
}

export function sanitizeCompletionText(raw: string): string {
  let cleaned = raw.replace(/\r\n/g, "\n");
  const fence = /^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n```\s*$/u.exec(cleaned.trim());
  if (fence?.[1] !== undefined) {
    cleaned = fence[1];
  }
  cleaned = cleaned.replace(/<\/?(?:cursor|prefix|suffix)>/gi, "");
  // Drop purely trailing empty lines beyond a single newline.
  return cleaned.replace(/\n{3,}$/u, "\n\n");
}

export async function generateInlineCompletion(
  req: InlineCompletionRequest,
  invokeModel: ScopedModelCall,
  signal?: AbortSignal,
): Promise<{ completion: string }> {
  const built = buildInlineCompletionPrompt(req);
  const raw = await invokeModel({
    systemPrompt: built.systemPrompt,
    userPrompt: built.userPrompt,
    signal,
  });
  const completion = sanitizeCompletionText(raw);
  return { completion: completion.trim().length > 0 ? completion : "" };
}
