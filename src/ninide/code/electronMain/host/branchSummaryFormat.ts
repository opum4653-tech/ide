/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface BranchSummaryMessage {
  role?: string;
  content?: unknown;
}

export function textOfBranchSummaryMessageContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter((part): part is { type: string; text?: string } => typeof part === "object" && part !== null)
      .map((part) => (part.type === "text" && typeof part.text === "string" ? part.text : ""))
      .filter(Boolean)
      .join(" ");
  }
  return "";
}

export function formatBranchSummaryText(
  messages: readonly BranchSummaryMessage[],
  options: { maxTotal?: number; maxUser?: number; maxAssistant?: number } = {},
): string | null {
  const maxTotal = options.maxTotal ?? 1200;
  const maxUser = options.maxUser ?? 200;
  const maxAssistant = options.maxAssistant ?? 400;
  const lines: string[] = [];
  for (const message of messages) {
    const text = textOfBranchSummaryMessageContent(message.content).trim();
    if (!text) continue;
    lines.push(message.role === "user" ? `> ${text.slice(0, maxUser)}` : text.slice(0, maxAssistant));
  }
  if (lines.length === 0) return null;
  return lines.join("\n").slice(0, maxTotal);
}
