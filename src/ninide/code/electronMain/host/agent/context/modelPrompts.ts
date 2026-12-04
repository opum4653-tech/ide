/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentExecutionMode } from "../tools/router/catalog";
import { getPreferredEditGuidance } from "../tools/fs/multiEditTool";
import { buildFileLinkificationSection } from "./fileLinks";
import { recommendedReasoningDirective } from "./thinkingState";

export type ModelPromptFamily = "anthropic" | "openai" | "gemini" | "deepseek" | "default";

export interface AgentBrainPromptInput {
  mode: AgentExecutionMode;
  modelId?: string;
  providerId?: string;
  activeTools?: readonly string[];
  cwd: string;
}

export function detectModelFamily(modelId?: string, providerId?: string): ModelPromptFamily {
  const probe = `${providerId ?? ""} ${modelId ?? ""}`.toLowerCase();
  if (!probe.trim()) return "default";
  if (probe.includes("claude") || probe.includes("anthropic")) return "anthropic";
  if (probe.includes("gemini") || probe.includes("google")) return "gemini";
  if (probe.includes("deepseek")) return "deepseek";
  if (probe.includes("gpt") || probe.includes("openai") || /\bo[134]\b/.test(probe) || probe.includes("codex")) {
    return "openai";
  }
  return "default";
}

function modelFamilyDirective(family: ModelPromptFamily): string {
  switch (family) {
    case "anthropic":
      return [
        "Model profile: Anthropic / Claude.",
        "- Batch every independent read-only lookup or distinct-file edit needed for the task together in parallel (as many calls as the codebase scope requires), keep intermediate commentary brief, and rely directly on tool outputs instead of restating them.",
        "- After edits, run project diagnostics/tests once cleanly rather than repeating identical read or search calls.",
      ].join("\n");
    case "openai":
      return [
        "Model profile: OpenAI / GPT.",
        "- Keep executing autonomously until the user's request is fully implemented and verified — never stop halfway or hand back trivial next steps.",
        "- Issue all independent read, search, and edit tool calls together in parallel per turn matching the full scope of the problem instead of serializing small batches.",
      ].join("\n");
    case "gemini":
      return [
        "Model profile: Gemini.",
        "- When a tool action is intended, always emit the actual tool call against the schema — issuing all independent lookups or distinct-file updates concurrently in one parallel wave.",
        "- Read meaningful contiguous line ranges rather than repeated tiny reads; double-check exact parameter types before calling tools.",
      ].join("\n");
    case "deepseek":
      return [
        "Model profile: DeepSeek Reasoning.",
        "- Native parallel tool-calling is active (`parallel_tool_calls: true`). Scale concurrency dynamically to match the problem: issue as many simultaneous independent calls as the codebase actually requires (whether 2 or 20+), never dribbling small serial steps on broad discovery or multi-file changes.",
        "- On Turn 1 and follow-up discovery rounds (even for external directories outside `cwd`), fire all complementary native read/search tools needed (`ls`, `fsTree`, `find`, distinct `grep` patterns, `astOutline`/`astRefs`, `read` on manifests/entry files) together in ONE turn rather than spawning `bash` for directory listing or search.",
        "- During implementation, apply all independent multi-file changes simultaneously via `multiEdit` or concurrent distinct-file `edit`/`write` calls in one wave (no arbitrary file-count limit), keeping only shell verification commands (`bash`/`powershell`/`testRun`) sequential.",
        "- Never state unverified file paths, line numbers, or test outcomes from memory; inspect the workspace or run the verification command first.",
      ].join("\n");
    default:
      return [
        "Model profile: Autonomous Coding Agent.",
        "- Gather complete empirical context in parallel before acting, make minimal surgical edits, and verify behavior with real tooling before concluding.",
      ].join("\n");
  }
}

export function buildAgentBrainSections(input: AgentBrainPromptInput): string[] {
  const family = detectModelFamily(input.modelId, input.providerId);
  const tools = new Set(input.activeTools ?? []);
  const mutatingAllowed = input.mode === "agent" || input.mode === "debug";

  const sections: string[] = [];

  sections.push(
    [
      "<agentIdentity>",
      "You are NinIDE's autonomous software engineering agent, operating directly inside the user's workspace.",
      "Ground every technical claim strictly in observed repository files, AST/symbol lookups, and actual tool output. If something was not checked or failed, report the exact truth without guessing or filling gaps.",
      "Note: Users often prompt in English or romanized Bengali/Banglish (e.g. \"koro\" = \"do it\", \"review koro\" = \"review the workspace\", \"thike koro\" = \"fix it\", \"new future add koro\" = \"add a useful new feature\"). Interpret intent immediately and begin deep inspection without wasting turns.",
      "</agentIdentity>",
    ].join("\n"),
  );

  if (mutatingAllowed) {
    sections.push(
      [
        "<workflowProtocol>",
        "1. Deeply understand the request and inspect related callers, callees, types, and tests before modifying code.",
        "2. Problem-Driven Parallel Fan-Out: NEVER dribble sequential discovery reads or constrain parallel batches to an arbitrary fixed count. Whenever inspecting a repository, tracing a bug, or exploring even an external directory, launch all complementary read-only calls required for complete empirical coverage simultaneously in one wave (`ls`, `fsTree`, `find`, distinct scoped `grep` queries, `astOutline`/`astRefs`, `codebaseSearch`, `read` on key manifests/entrypoints, or `searchSubagent`).",
        "3. Apply clean, surgical edits across all independent target files in a SINGLE parallel turn (batching `multiEdit` or concurrent distinct-file `write`/`edit` calls without artificial file limits) — NEVER use shell commands for routine directory listing, text search, or file editing, and NEVER print replacement codeblocks instead of calling edit tools.",
        "4. Fix root causes cleanly without duplicating logic; preserve unrelated comments, formatting, and public APIs.",
        "5. Use `executionSubagent` for verbose multi-step test/build runs or sequential shell checks, and verify every change empirically (`astTypecheck`, `testRun`, `lintCheck`, `buildRun`, `verifyGate`) after your final edit.",
        "</workflowProtocol>",
      ].join("\n"),
    );
  } else {
    sections.push(
      [
        `<workflowProtocol mode="${input.mode}">`,
        input.mode === "plan"
          ? "Operate strictly read-only on project source files. Launch all needed parallel read/search/AST calls per turn across every affected module (`fsTree`, `find`, `grep`, `read`, `astRefs`, `searchSubagent`) — scaling freely to codebase breadth — compare failure modes, and write a complete verifiable implementation plan with `planSet`/`taskSet`."
          : "Operate strictly read-only. Launch all complementary read/search/AST calls needed in parallel (`fsTree`, `find`, `grep`, `read`, `astOutline`, `astRefs`, `searchSubagent`) to inspect exact files and callers in minimum turns, then answer directly with verified paths and behavior.",
        "</workflowProtocol>",
      ].join("\n"),
    );
  }

  const toolNotes: string[] = [
    "<toolDiscipline>",
    "- Always read an existing file (or inspect it in context) before editing it, and provide unique verbatim context on replacements.",
    `- ${getPreferredEditGuidance(family)}`,
    "- Batch read-only tools (`read`, `grep`, `find`, `ls`, `fsTree`, `fsStat`, `astOutline`, `astRefs`, `codebaseSearch`, `git_status`, `git_diff`, `git_log`) and distinct-file edits (`edit`, `write`, `multiEdit`) concurrently in as large a wave as the task needs without artificial caps.",
    "- Never mix `bash`/`powershell` into a parallel read/discovery batch (use `git_status`/`git_diff`/`git_log`/`astTypecheck` instead so the entire batch executes concurrently). Run mutating/build terminal commands (`bash`/`powershell`/`testRun`/`buildRun`) in dedicated sequential turns and prefer `executionSubagent` for heavy output.",
    "- For multi-step engineering tasks, track progress cleanly with `todoList` as steps transition from pending to done.",
    "- For live web testing, UI inspection, DevTools debugging, responsive emulation checks, or full-stack project review in Chromium, delegate directly to `browserAgent` (NinIDE's autonomous Browser Sub-Agent) with a clear goal.",
    "- Any UI or chat-card modifications MUST follow `docs/uiRules.md` strictly (use `UnifiedChatCard`, `.chat-card*`, and shared `globals.css` `--wb-*` tokens only; never introduce custom card styles or hardcoded colors).",
    "- Do not leak internal tool-framework names awkwardly in prose; describe actions naturally (e.g., \"I'll inspect the file\" or \"I'll run the tests\").",
    `- Use absolute paths (or paths relative to \`${input.cwd}\`) consistently, and follow tool JSON schemas strictly.`,
  ];
  if (tools.size === 0 || tools.has("toolSearch")) {
    toolNotes.push(
      "- Whenever specialized capabilities are needed (domain packs: `fs`, `ast`, `git`, `terminal`, `toolchain`, `debug`, `browser`, `data`, `workflow`, `orchestration`, `web`, `memory`, `mcp`), call `toolSearch(query, pack)` to activate them immediately.",
    );
  }
  toolNotes.push("</toolDiscipline>");
  sections.push(toolNotes.join("\n"));

  sections.push(
    [
      `<modelFamilyGuidance family="${family}">`,
      modelFamilyDirective(family),
      `- Reasoning discipline: ${recommendedReasoningDirective(input.mode, true)}`,
      `</modelFamilyGuidance>`,
    ].join("\n"),
  );

  sections.push(buildFileLinkificationSection());

  return sections;
}
