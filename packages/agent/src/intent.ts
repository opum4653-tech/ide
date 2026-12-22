/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type PortableExecutionMode = "agent" | "plan" | "debug" | "ask";

export type TurnIntent = "casual" | "readonly" | "implement" | "debug";

const CASUAL_RE =
  /^\s*(?:hi+|hello+|hey+|yo|hola|assalamu\s*alaikum|salam|nomoshkar|thanks?|thank\s+you|thx|ok(?:ay)?|cool|great|good\s+(?:morning|afternoon|evening|night)|ki\s+obosta\??|kemon\s+acho\??|how\s+are\s+you\??|হ্যালো|হাই|সালাম|আসসালামু\s*আলাইকুম|নমস্কার|ধন্যবাদ|ঠিক\s*আছে|কেমন\s*আছো\??|কি\s*অবস্থা\??)\s*[!?.।]*\s*$/i;

const WRITE_VERBS_RE =
  /\b(fix|edit|write|create|add|implement|build|make|refactor|rewrite|migrate|update|modify|change|delete|remove|patch|rename|install|configure|setup|format|lint\s+fix|run|test|execute|apply|deploy|banao|bana(?:n|ao|te)|koro|koren|kor(?:o|un)|kore\s+dao|thik\s+koro|thike\s+koren|add\s+koro|remove\s+koro|edit\s+koro|likho|likhe\s+dao|bodle\s+dao|bodlo|chalao|chal(?:a|ao)|test\s+karo|check\s+karo|run\s+koro|fix\s+koro|update\s+koro|delete\s+koro|muchi\s+dao|baniye\s+dao|implement\s+koro)\b|ঠিক\s*কর(?:ো|ুন)|বানাও|বানিয়ে\s*দাও|তৈরি\s*কর(?:ো|ুন)|যোগ\s*কর(?:ো|ুন)|লিখ(?:ো|ুন)|লিখে\s*দাও|পরিবর্তন\s*কর(?:ো|ুন)|মুছে\s*ফেল(?:ো|ুন)|সংশোধন\s*কর(?:ো|ুন)|রান\s*কর(?:ো|ুন)|টেস্ট\s*কর(?:ো|ুন)|ইমপ্লিমেন্ট\s*কর(?:ো|ুন)|বদলে\s*দাও|ইনস্টল\s*কর(?:ো|ুন)|সংযোজন\s*কর(?:ো|ুন)|ডিলিট\s*কর(?:ো|ুন)|রিমুভ\s*কর(?:ো|ুন)|আপডেট\s*কর(?:ো|ুন)|ফিক্স\s*কর(?:ো|ুন)/i;

const READONLY_PREFIX_RE =
  /^\s*(?:\/(?:review|explain)\b|review\b|audit\b|analyze\b|analyse\b|inspect\b|explain\b|describe\b|summarize\b|summarise\b|compare\b|check\b|how\s+(?:does|do|is|are)\b|what\s+(?:is|are|does)\b|where\s+(?:is|are)\b|why\s+(?:is|does|did)\b|list\b|show\s+me\b|trace\b|find\b|search\b|dekho\b|deken\b|bujhao\b|ব্যাখ্যা|বর্ণনা|সারসংক্ষেপ|তুলনা|পরীক্ষা\s*কর(?:ো|ুন)|চেক\s*কর(?:ো|ুন)|দেখাও|দেখুন|বলো|বলুন|খুঁজে\s*দাও|খোঁজ(?:ো|ুন)|কীভাবে|কিভাবে|কোথায়|কেন|কী\s|কি\s|তালিকা|বিশ্লেষণ|রিভিউ)/i;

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
 * 0ms deterministic turn-intent classifier. Used exclusively for pruning unneeded tool schemas
 * on read-only or casual turns (saving input tokens and preventing off-goal drift) while
 * preserving the user's configured LLM thinkingLevel intact.
 */
export function classifyTurnIntent(promptText: string | undefined, mode: PortableExecutionMode): TurnIntent {
  if (mode === "debug") return "debug";
  if (mode === "ask") return CASUAL_RE.test(promptText ?? "") ? "casual" : "readonly";

  const text = (promptText ?? "").trim();
  if (!text) return mode === "plan" ? "readonly" : "implement";
  if (text.startsWith("/")) {
    if (/^\/(?:review|explain)\b/i.test(text)) return "readonly";
    if (/^\/debug\b/i.test(text)) return "debug";
    return "implement";
  }
  if (CASUAL_RE.test(text)) return "casual";
  if (mode === "plan") return "readonly";

  if (READONLY_PREFIX_RE.test(text) && !WRITE_VERBS_RE.test(text)) {
    return "readonly";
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
