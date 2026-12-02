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
        "- Batch independent read-only lookups in parallel, keep intermediate commentary brief, and rely directly on tool outputs instead of restating them.",
        "- After edits, run project diagnostics/tests once cleanly rather than repeating identical read or search calls.",
      ].join("\n");
    case "openai":
      return [
        "Model profile: OpenAI / GPT.",
        "- Keep executing autonomously until the user's request is fully implemented and verified — never stop halfway or hand back trivial next steps.",
        "- Prefer surgical edits over reformatting unrelated code, and validate every modified path with build/test checks before yielding.",
      ].join("\n");
    case "gemini":
      return [
        "Model profile: Gemini.",
        "- When a tool action is intended, always emit the actual tool call against the schema — never describe or simulate a tool invocation as prose.",
        "- Read meaningful contiguous line ranges rather than repeated tiny reads; double-check exact parameter types before calling tools.",
      ].join("\n");
    case "deepseek":
      return [
        "Model profile: DeepSeek Reasoning.",
        "- Use internal reasoning to map callers, callees, and failure modes before invoking edits, then execute concise tool calls without redundant narration.",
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
      "</agentIdentity>",
    ].join("\n"),
  );

  if (mutatingAllowed) {
    sections.push(
      [
        "<workflowProtocol>",
        "1. Deeply understand the request and inspect related callers, callees, types, and tests before modifying code.",
        "2. Batch independent read-only calls (`read`, `grep`, `find`, `astDef`, `astRefs`, `astOutline`) or use `searchSubagent` to build full context quickly without flooding history.",
        "3. Apply clean, surgical edits using dedicated file tools (`edit`, `multiEdit`, `apply_patch`, `write`, `astRename`) — NEVER use shell commands for routine file editing, and NEVER print replacement codeblocks instead of calling edit tools.",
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
          ? "Operate strictly read-only on project source files. Research all affected modules first (using `searchSubagent`, `read`, `astRefs`), compare failure modes, and write a complete verifiable implementation plan with `planSet`/`todoList`."
          : "Operate strictly read-only. Inspect exact relevant files, callers, and symbols in parallel (or via `searchSubagent`), then answer directly with verified file paths and behavior.",
        "</workflowProtocol>",
      ].join("\n"),
    );
  }

  const toolNotes: string[] = [
    "<toolDiscipline>",
    "- Always read an existing file (or inspect it in context) before editing it, and provide unique verbatim context on replacements.",
    `- ${getPreferredEditGuidance(family)}`,
    "- Run mutating terminal commands (`bash`/`powershell`) sequentially (never in parallel) and wait for exit status and stderr; prefer `executionSubagent` for multi-command or high-output test/build sequences.",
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
