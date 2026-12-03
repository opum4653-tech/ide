/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentExecutionMode } from "../router/catalog";
import { getPreferredEditGuidance } from "../fs/multiEditTool";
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
        "- Batch 5-10 independent read-only lookups or distinct-file edits in parallel per turn, keep intermediate commentary brief, and rely directly on tool outputs instead of restating them.",
        "- After edits, run project diagnostics/tests once cleanly rather than repeating identical read or search calls.",
      ].join("\n");
    case "openai":
      return [
        "Model profile: OpenAI / GPT.",
        "- Keep executing autonomously until the user's request is fully implemented and verified — never stop halfway or hand back trivial next steps.",
        "- Issue 5-10 parallel read/search/edit tool calls per turn whenever targets are independent instead of dribbling 1-2 calls at a time.",
      ].join("\n");
    case "gemini":
      return [
        "Model profile: Gemini.",
        "- When a tool action is intended, always emit the actual tool call against the schema — batching 5-10 parallel calls when exploring or updating multiple files.",
        "- Read meaningful contiguous line ranges rather than repeated tiny reads; double-check exact parameter types before calling tools.",
      ].join("\n");
    case "deepseek":
      return [
        "Model profile: DeepSeek Reasoning.",
        "- Native parallel tool-calling is active (ideal batch size: 5-10 simultaneous calls per turn). NEVER settle into a 2-tool habit on exploration or multi-file work.",
        "- On Turn 1 and follow-up discovery rounds (even for external directories outside `cwd`), fire 5-8 complementary native tools (`ls`, `fsTree`, `find`, multiple `grep` patterns, and `read` on manifests/entry files) together in ONE turn rather than spawning `bash` for directory listing or search.",
        "- During implementation, apply multi-file changes simultaneously via `multiEdit` or parallel distinct-file `edit`/`write` calls (up to 10 files at once), keeping only shell verification commands (`bash`/`powershell`/`testRun`) sequential.",
        "- Never state unverified file paths, line numbers, or test outcomes from memory; inspect the workspace or run the verification command first.",
      ].join("\n");
    default:
      return [
        "Model profile: Autonomous Coding Agent.",
        "- Gather empirical context before acting, make minimal surgical edits, and verify behavior with real tooling before concluding.",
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
        "2. Parallel Fan-Out Mandate (5-10 tools/turn): NEVER dribble 1-2 reads or searches per turn. Whenever inspecting a repository, tracing a bug, or exploring even an external project directory, fire 5-10 complementary read-only calls simultaneously in one turn (`ls`, `fsTree`, `find`, distinct scoped `grep` queries, `astOutline`/`astRefs`, `codebaseSearch`, `read` on key manifests/entrypoints, or `searchSubagent`).",
        "3. Apply clean, surgical edits across up to 10 independent files in a SINGLE parallel turn (batching `multiEdit` or parallel distinct-file `write`/`edit` calls) — NEVER use shell commands for routine directory listing, text search, or file editing, and NEVER print replacement codeblocks instead of calling edit tools.",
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
          ? "Operate strictly read-only on project source files. Launch 5-10 parallel read/search/AST calls per turn across all affected modules (`fsTree`, `find`, `grep`, `read`, `astRefs`, `searchSubagent`), compare failure modes, and write a complete verifiable implementation plan with `planSet`/`taskSet`."
          : "Operate strictly read-only. Launch 5-10 complementary read/search/AST calls in parallel (`fsTree`, `find`, `grep`, `read`, `astOutline`, `astRefs`, `searchSubagent`) to inspect exact files and callers in minimum turns, then answer directly with verified paths and behavior.",
        "</workflowProtocol>",
      ].join("\n"),
    );
  }

  const toolNotes: string[] = [
    "<toolDiscipline>",
    "- Always read an existing file (or inspect it in context) before editing it, and provide unique verbatim context on replacements.",
    `- ${getPreferredEditGuidance(family)}`,
    "- Batch read-only tools (`read`, `grep`, `find`, `ls`, `fsTree`, `fsStat`, `astOutline`, `astRefs`, `codebaseSearch`, `git_status`, `git_diff`, `git_log`) and distinct-file edits (`edit`, `write`, `multiEdit`) aggressively — aim for 5-10 concurrent calls per batch rather than 2.",
    "- Never mix `bash`/`powershell` into a parallel read/discovery batch (use `git_status`/`git_diff`/`git_log`/`astTypecheck` instead so the entire batch executes concurrently). Run mutating/build terminal commands (`bash`/`powershell`/`testRun`/`buildRun`) in dedicated sequential turns and prefer `executionSubagent` for heavy output.",
    "- For multi-step engineering tasks, track progress cleanly with `todoList` as steps transition from pending to done.",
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
