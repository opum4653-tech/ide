/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type PortableExecutionMode = "agent" | "plan" | "debug" | "ask";

export type TurnIntent = "casual" | "readonly" | "implement" | "debug";

const CASUAL_MINIMAL_TOOLS = ["read", "find", "ls", "toolSearch"] as const;

const MUTATING_OR_BOOKKEEPING_TOOLS = new Set([
  "edit",
  "multiEdit",
  "write",
  "apply_patch",
  "taskManage",
  "planSet",
  "submitPlan",
  "powershell",
  "bash",
  "executionSubagent",
  "subRun",
  "swarmRun",
]);

/**
 * Deterministic structural harness classifier. Uses strictly execution mode and explicit
 * slash commands (`Agent Harness != LLM Model`) rather than brittle human-language regexes,
 * preserving natural multilingual reasoning for the underlying model and stabilizing KV caches.
 */
export function classifyTurnIntent(promptText: string | undefined, mode: PortableExecutionMode): TurnIntent {
  if (mode === "debug") return "debug";
  if (mode === "ask" || mode === "plan") return "readonly";

  const text = (promptText ?? "").trim();
  if (text.startsWith("/")) {
    if (/^\/(?:review|explain)\b/i.test(text)) return "readonly";
    if (/^\/debug\b/i.test(text)) return "debug";
  }
  return "implement";
}

/**
 * Returns the subset of active core tools appropriate for the resolved intent.
 * `toolSearch` stays preserved so the model can still escalate explicitly when needed.
 */
export function pruneToolsForTurnIntent(
  tools: readonly string[],
  mode: PortableExecutionMode,
  intent: TurnIntent,
): string[] {
  if (intent === "casual") {
    const allowed = new Set<string>(CASUAL_MINIMAL_TOOLS);
    const filtered = tools.filter((name) => allowed.has(name));
    return filtered.length > 0 ? filtered : [...tools];
  }
  if (intent === "readonly" && mode === "agent") {
    const filtered = tools.filter((name) => !MUTATING_OR_BOOKKEEPING_TOOLS.has(name));
    return filtered.length > 0 ? filtered : [...tools];
  }
  return [...tools];
}
