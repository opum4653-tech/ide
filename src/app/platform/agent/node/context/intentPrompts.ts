/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Dedicated Slash Intent Specialization adapted from VS Code Copilot Chat
 * (`explainIntent.ts`, `fixIntent.ts`, `reviewIntent.ts`, `terminalIntent.ts`).
 */

export type SlashIntentKind = "explain" | "fix" | "review" | "terminal" | "tests" | "bestofn";

export function detectSlashIntent(promptText: string): SlashIntentKind | null {
  const m = /^\s*\/(explain|fix|review|terminal|tests|best-of-n|bestofn)\b/i.exec(promptText || "");
  if (!m) return null;
  const raw = m[1]!.toLowerCase();
  if (raw === "best-of-n" || raw === "bestofn") return "bestofn";
  if (raw === "explain" || raw === "fix" || raw === "review" || raw === "terminal" || raw === "tests") {
    return raw;
  }
  return null;
}

export function buildIntentGuidanceSection(promptText: string): string {
  const intent = detectSlashIntent(promptText);
  if (!intent) return "";

  switch (intent) {
    case "explain":
      return [
        `<intentGuidance kind="explain">`,
        "Explain how the referenced file, symbol, or architecture works based strictly on verified repository reads.",
        "- Trace data flow step by step, cite clickable `[symbol](file#Lline)` references, and do not modify files unless explicitly asked.",
        "</intentGuidance>",
      ].join("\n");
    case "fix":
      return [
        `<intentGuidance kind="fix">`,
        "Diagnose the root cause and apply a targeted minimal fix:",
        "- Inspect diagnostics (`astTypecheck`, `testFailure`) and read callers/callees before editing; prove the fix with a verification run afterward.",
        "</intentGuidance>",
      ].join("\n");
    case "review":
      return [
        `<intentGuidance kind="review">`,
        "Perform an adversarial senior code review focusing on correctness, edge cases, race conditions, security/layer boundaries, and missing tests.",
        "- Optionally activate `git_diff` / `scmChanges` via `toolSearch(pack=\"git\")` to scan current diffs and cite clickable `[file#Lline](path#Lline)` findings.",
        "</intentGuidance>",
      ].join("\n");
    case "bestofn":
      return [
        `<intentGuidance kind="best-of-n">`,
        "Run parallel candidate solutions in isolated git worktrees: activate `gitWorktree` via `toolSearch(pack=\"git\")` and `subRun` via `toolSearch(pack=\"orchestration\")`, bootstrap worktree configs if present, compare diffs/tests objectively, and merge or apply the winning candidate cleanly.",
        "</intentGuidance>",
      ].join("\n");
    case "terminal":
      return [
        `<intentGuidance kind="terminal">`,
        "Focus on shell execution, environment diagnostics, and build/CLI commands tailored for the workspace's OS/shell shown in `<environment>`.",
        "- Verify `package.json` scripts and active `<terminals>` before invoking commands.",
        "</intentGuidance>",
      ].join("\n");
    case "tests":
      return [
        `<intentGuidance kind="tests">`,
        "Write focused, deterministic tests matching the workspace's existing test framework and execute them cleanly to confirm passing status.",
        "</intentGuidance>",
      ].join("\n");
  }
}
