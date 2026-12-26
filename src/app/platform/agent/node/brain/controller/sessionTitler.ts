/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { basename } from "node:path";
import type { BrainModelInvoker } from "../../endpoint/modelAdapter";

export const MAX_GENERATED_TITLE_CHARS = 64;
const TITLE_TIMEOUT_MS = 8_000;

const PLACEHOLDER_TITLE_RE =
  /^(?:\(no messages\)|New Chat|Forked Chat|Untitled Chat|Untitled Session|App|Pi \u4f1a\u8bdd|\u65b0\u4f1a\u8bdd|\u5206\u53c9\u4f1a\u8bdd|\u672a\u547d\u540d\u4f1a\u8bdd)$/i;

const GENERIC_PROMPT_ONLY_RE =
  /^(?:hi+|hello+|hey+|yo+|hola|ki obosta|kemon acho|review koro|check koro|deken|dekho|help|test|ok|okay|ping|start)[?!.\s]*$/i;

export interface GenerateSessionTitleInput {
  userText: string;
  assistantText: string;
  toolsUsed?: readonly string[];
  cwd?: string;
  modelInvoker?: BrainModelInvoker;
}

export function isPlaceholderTitleName(name?: string | null): boolean {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return true;
  return PLACEHOLDER_TITLE_RE.test(trimmed);
}

export function normalizeGeneratedSessionTitle(raw: string): string {
  const withoutThink = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<think>[\s\S]*/gi, "")
    .trim();
  const firstLine =
    withoutThink
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean) ?? "";

  let cleaned = firstLine
    .replace(/^(?:title|session title)\s*[:\-]\s*/i, "")
    .replace(/^#+\s*/, "")
    .replace(/^["'`“‘]+|["'`”’]+$/g, "")
    .replace(/[*_`]+/g, "")
    .replace(/[.:;!?]+$/, "")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned || isPlaceholderTitleName(cleaned)) return "";
  if (cleaned.length <= MAX_GENERATED_TITLE_CHARS) return cleaned;

  const slice = cleaned.slice(0, MAX_GENERATED_TITLE_CHARS);
  const lastSpace = slice.lastIndexOf(" ");
  return (lastSpace >= 20 ? slice.slice(0, lastSpace) : slice).trim();
}

export function deriveFallbackSessionTitle(input: {
  userText: string;
  assistantText: string;
  toolsUsed?: readonly string[];
  cwd?: string;
}): string {
  const tools = (input.toolsUsed ?? []).map((t) => t.toLowerCase());
  const repoName = input.cwd ? basename(input.cwd.replace(/[\\/]+$/, "")) : "";
  const repoPrefix = repoName && repoName.length <= 20 && !/^users?$/i.test(repoName) ? `${repoName} ` : "";

  const headingMatch = input.assistantText.match(/^#{1,3}\s+([^\r\n]+)/m);
  if (headingMatch?.[1]) {
    const normalizedHeading = normalizeGeneratedSessionTitle(headingMatch[1]);
    if (normalizedHeading && normalizedHeading.length >= 6) {
      return normalizedHeading;
    }
  }

  const hasGit = tools.some((t) => t.startsWith("git_") || t === "gitstatus" || t === "gitdiff" || t === "gitlog");
  const hasEdit = tools.some((t) => /(?:edit|write|create_file|apply_patch)/i.test(t));
  const hasRun = tools.some((t) => /(?:bash|powershell|pwsh|terminal|test|build)/i.test(t));
  const hasRead = tools.some((t) => /(?:read|grep|glob|search|analyze|fstree|ls)/i.test(t));

  if (hasEdit && hasRun) return `${repoPrefix}Code Changes & Verification`.trim();
  if (hasEdit) return `${repoPrefix}Implementation Updates`.trim();
  if (hasGit && hasRead) return `${repoPrefix}Diff & Code Review`.trim();
  if (hasGit) return `${repoPrefix}Git Status & Changes`.trim();
  if (hasRead && hasRun) return `${repoPrefix}Codebase & Command Check`.trim();
  if (hasRead) return `${repoPrefix}Codebase Inspection`.trim();

  const cleanUser = input.userText.replace(/\s+/g, " ").trim();
  if (cleanUser && !GENERIC_PROMPT_ONLY_RE.test(cleanUser)) {
    const normalizedUser = normalizeGeneratedSessionTitle(cleanUser);
    if (normalizedUser) return normalizedUser;
  }

  const assistantSummaryLine =
    input.assistantText
      .replace(/^\[[A-Z]+\]\s*/gm, "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length >= 8 && !/^(?:hi+|hello+|ভালো আছি|স্বাগতম|sure|certainly)/i.test(l)) ?? "";
  if (assistantSummaryLine) {
    const normalizedAssist = normalizeGeneratedSessionTitle(assistantSummaryLine);
    if (normalizedAssist) return normalizedAssist;
  }

  return repoPrefix ? `${repoPrefix}Session`.trim() : "General Assistance";
}

export async function generateSessionTitle(input: GenerateSessionTitleInput): Promise<string> {
  const userSnippet = input.userText.replace(/\s+/g, " ").trim().slice(0, 400);
  const assistantSnippet = input.assistantText.replace(/\s+/g, " ").trim().slice(0, 700);
  const tools = input.toolsUsed ?? [];

  if (input.modelInvoker) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TITLE_TIMEOUT_MS);
    timer.unref?.();
    try {
      const repoName = input.cwd ? basename(input.cwd.replace(/[\\/]+$/, "")) : "";
      const raw = await input.modelInvoker({
        role: "fast",
        signal: controller.signal,
        systemPrompt: [
          "You generate concise, descriptive sidebar conversation titles (2 to 6 words, under 55 characters).",
          "Summarize the actual technical task, topic, or outcome — NEVER echo raw casual prompts like 'review koro', 'hi', or 'check this'.",
          "Output ONLY the plain title text. No quotes, no markdown formatting, no trailing period.",
        ].join(" "),
        userPrompt: [
          repoName ? `Workspace: ${repoName}` : "",
          tools.length > 0 ? `Tools used: ${[...new Set(tools)].slice(0, 6).join(", ")}` : "",
          `User message: ${userSnippet || "(empty)"}`,
          `Assistant summary: ${assistantSnippet || "(none yet)"}`,
        ]
          .filter(Boolean)
          .join("\n"),
      });
      const normalized = normalizeGeneratedSessionTitle(raw);
      if (normalized && !GENERIC_PROMPT_ONLY_RE.test(normalized)) {
        return normalized;
      }
    } catch {
      // Fall back cleanly to deterministic semantic summary when fast model call fails or times out.
    } finally {
      clearTimeout(timer);
    }
  }

  return deriveFallbackSessionTitle({
    userText: userSnippet,
    assistantText: assistantSnippet,
    toolsUsed: tools,
    cwd: input.cwd,
  });
}
