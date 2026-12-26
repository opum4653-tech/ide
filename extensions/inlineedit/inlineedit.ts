/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface InlineEditRequest {
  path: string;
  language: string;
  content: string;
  selectionText?: string;
  startLine: number;
  endLine: number;
  instruction: string;
}

export interface InlineEditResult {
  originalContent: string;
  modifiedContent: string;
  replacedRange: { startLine: number; endLine: number };
  estimatedInputChars: number;
}

export type ScopedModelCall = (args: {
  systemPrompt: string;
  userPrompt: string;
  signal?: AbortSignal;
}) => Promise<string>;

const CONTEXT_PADDING_LINES = 40;
const MAX_WHOLE_FILE_CHARS = 32_000;

export function stripMarkdownCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fence = /^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```\s*$/u.exec(trimmed);
  if (fence?.[1] !== undefined) return fence[1];
  return trimmed;
}

export function buildInlineEditPrompt(req: InlineEditRequest): {
  systemPrompt: string;
  userPrompt: string;
  prefixLines: string[];
  targetLines: string[];
  suffixLines: string[];
  clampedStart: number;
  clampedEnd: number;
} {
  const allLines = req.content.replace(/\r\n/g, "\n").split("\n");
  const clampedStart = Math.max(1, Math.min(allLines.length, req.startLine || 1));
  const clampedEnd = Math.max(clampedStart, Math.min(allLines.length, req.endLine || clampedStart));

  const targetLines = allLines.slice(clampedStart - 1, clampedEnd);
  const ctxBeforeStart = Math.max(0, clampedStart - 1 - CONTEXT_PADDING_LINES);
  const ctxAfterEnd = Math.min(allLines.length, clampedEnd + CONTEXT_PADDING_LINES);

  const prefixContext = allLines.slice(ctxBeforeStart, clampedStart - 1).join("\n");
  const suffixContext = allLines.slice(clampedEnd, ctxAfterEnd).join("\n");

  const systemPrompt = [
    "You perform surgical inline code edits inside a single file.",
    "Return ONLY the replacement code for `<target>` with exact indentation preserved.",
    "Do NOT include markdown explanations or unchanged surrounding lines.",
  ].join(" ");

  const userPrompt = [
    `File: ${req.path} (${req.language || "plaintext"})`,
    `Instruction: ${req.instruction.trim()}`,
    prefixContext ? `<before>\n${prefixContext.slice(-MAX_WHOLE_FILE_CHARS / 2)}\n</before>` : "",
    `<target lines="${clampedStart}-${clampedEnd}">\n${targetLines.join("\n")}\n</target>`,
    suffixContext ? `<after>\n${suffixContext.slice(0, MAX_WHOLE_FILE_CHARS / 2)}\n</after>` : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  return {
    systemPrompt,
    userPrompt,
    prefixLines: allLines.slice(0, clampedStart - 1),
    targetLines,
    suffixLines: allLines.slice(clampedEnd),
    clampedStart,
    clampedEnd,
  };
}

export async function generateInlineEdit(
  req: InlineEditRequest,
  invokeModel: ScopedModelCall,
  signal?: AbortSignal,
): Promise<InlineEditResult> {
  if (!req.instruction.trim()) {
    throw new Error("Inline edit instruction is empty.");
  }
  const built = buildInlineEditPrompt(req);
  const rawReply = await invokeModel({
    systemPrompt: built.systemPrompt,
    userPrompt: built.userPrompt,
    signal,
  });
  const replacement = stripMarkdownCodeFence(rawReply);
  const usesCrlf = req.content.includes("\r\n");
  const eol = usesCrlf ? "\r\n" : "\n";
  const nextLines = [
    ...built.prefixLines,
    ...(replacement.length > 0 ? replacement.split(/\r?\n/u) : []),
    ...built.suffixLines,
  ];
  return {
    originalContent: req.content,
    modifiedContent: nextLines.join(eol),
    replacedRange: { startLine: built.clampedStart, endLine: built.clampedEnd },
    estimatedInputChars: built.systemPrompt.length + built.userPrompt.length,
  };
}
