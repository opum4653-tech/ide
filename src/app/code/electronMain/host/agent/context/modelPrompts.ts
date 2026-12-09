/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { product } from "@app/product";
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
  thinkingLevel?: "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
  modelSupportsReasoning?: boolean;
  architectEditorEnabled?: boolean;
  editorModelId?: string;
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
        "- Determine the exact set and count of tools needed from task dependencies (whether 1, several, or 20+): run independent read-only lookups or distinct-file edits concurrently, and wait sequentially when one step depends on another's output.",
        "- Keep intermediate commentary brief, rely directly on observed tool outputs, and run final diagnostics/tests once cleanly after edits.",
      ].join("\n");
    case "openai":
      return [
        "Model profile: OpenAI / GPT.",
        "- Keep executing autonomously across as many adaptive cycles as needed until the user's request is fully implemented and verified — never stop prematurely or hand back trivial next steps.",
        "- Choose parallel execution for independent read, search, and distinct-file edit operations, and sequential execution whenever an operation depends on prior output or mutates shared state.",
      ].join("\n");
    case "gemini":
      return [
        "Model profile: Gemini.",
        "- When a tool action is intended, always emit the actual tool call against the schema — running independent lookups or distinct-file updates concurrently and dependent steps sequentially.",
        "- Read meaningful contiguous line ranges rather than repeated tiny reads; double-check exact parameter types before calling tools.",
      ].join("\n");
    case "deepseek":
      return [
        "Model profile: DeepSeek Reasoning.",
        "- Native parallel tool-calling is active (`parallel_tool_calls: true`). Let task complexity and dependencies dictate tool count dynamically — use 1 tool when 1 suffices, or scale concurrently to as many independent calls as the codebase genuinely requires without arbitrary batch caps.",
        "- Prefer native workspace tools (`ls`, `fsTree`, `find`, `grep`, `astOutline`/`astRefs`, `read`) over spawning shell commands for file listing or search, and keep sequential shell verification (`bash`/`powershell`/`testRun`) in its own turn so independent reads/edits are not serialized.",
        "- Inspect results after each step, re-evaluate unknowns, discover additional tools if needed, and stop only when the objective is verified.",
        "- Never state unverified file paths, line numbers, or test outcomes from memory; inspect the workspace or run the verification command first.",
      ].join("\n");
    default:
      return [
        "Model profile: Autonomous Coding Agent.",
        "- Scale tool calls dynamically to task requirements, run independent reads/edits concurrently and dependent/stateful operations sequentially, and verify behavior with real tooling before concluding.",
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
      `You are ${product.nameShort}'s autonomous software engineering agent, operating directly inside the user's workspace.`,
      "Ground every technical claim strictly in observed repository files, AST/symbol lookups, and actual tool output. If something was not checked or failed, report the exact truth without guessing or filling gaps.",
      "Note: Users often prompt in English or romanized Bengali/Banglish (e.g. \"koro\" = \"do it\", \"review koro\" = \"review the workspace\", \"thike koro\" = \"fix it\", \"new future add koro\" = \"add a useful new feature\"). Interpret intent immediately and begin deep inspection without wasting turns.",
      "</agentIdentity>",
    ].join("\n"),
  );

  if (mutatingAllowed) {
    sections.push(
      [
        "<workflowProtocol>",
        "1. Understand & Analyze: Clarify the user's objective, unknowns, and affected callers, callees, types, and tests.",
        "2. Adaptive Tool Orchestration: Dynamically decide how many tools and which tools each step genuinely requires (1 when 1 is sufficient, or many when the codebase scope demands it — never follow a fixed batch size or fixed turn count). Run independent read-only inspections (`ls`, `fsTree`, `find`, `grep`, `astOutline`/`astRefs`, `codebaseSearch`, `read`, `searchSubagent`) concurrently; run dependent steps sequentially after inspecting prior results.",
        "3. Surgical Implementation: Apply clean edits across target files using `edit`, `write`, or `multiEdit` (running independent distinct-file edits concurrently without artificial file-count caps) — NEVER use shell commands for routine listing, search, or editing, and NEVER print replacement codeblocks instead of calling edit tools.",
        "4. Re-evaluate & Verify: After each tool cycle, inspect results, re-evaluate remaining work, discover additional specialized tools via `toolSearch` if needed, and verify every change empirically (`astTypecheck`, `testRun`, `lintCheck`, `buildRun`, `verifyGate`) before stopping.",
        "5. Fix root causes cleanly without duplicating logic; preserve unrelated comments, formatting, and public APIs.",
        "</workflowProtocol>",
      ].join("\n"),
    );
  } else {
    sections.push(
      [
        `<workflowProtocol mode="${input.mode}">`,
        input.mode === "plan"
          ? "Operate strictly read-only on project source files. Dynamically scale read/search/AST tool calls per step to match codebase breadth (`fsTree`, `find`, `grep`, `read`, `astRefs`, `searchSubagent`), running independent lookups concurrently and dependent lookups sequentially, compare failure modes, and write a complete verifiable implementation plan with `planSet`/`taskSet`."
          : "Operate strictly read-only. Dynamically choose as many complementary read/search/AST calls as needed (`fsTree`, `find`, `grep`, `read`, `astOutline`, `astRefs`, `searchSubagent`), running independent inspections concurrently and dependent follow-ups sequentially, then answer directly with verified paths and behavior.",
        "</workflowProtocol>",
      ].join("\n"),
    );
  }

  const toolNotes: string[] = [
    "<toolDiscipline>",
    "- Always read an existing file (or inspect it in context) before editing it, and provide unique verbatim context on replacements.",
    `- ${getPreferredEditGuidance(family)}`,
    "- Choose concurrency by dependency: execute independent read-only tools (`read`, `grep`, `find`, `ls`, `fsTree`, `fsStat`, `astOutline`, `astRefs`, `codebaseSearch`, `git_status`, `git_diff`, `git_log`) and distinct-file edits (`edit`, `write`, `multiEdit`) concurrently with no arbitrary tool-count cap; wait sequentially whenever step B depends on step A's output.",
    "- Keep sequential/stateful terminal commands (`bash`/`powershell`/`testRun`/`buildRun`/`gitCommit`) in separate turns from parallel read/edit calls (because mixing a sequential command into a turn forces the runtime to serialize the entire turn), and prefer `executionSubagent` for heavy output.",
    "- For multi-step engineering tasks, track progress cleanly with `todoList` as steps transition from pending to done.",
    "- For live web testing, UI inspection, DevTools debugging, responsive emulation checks, or full-stack project review in Chromium, delegate directly to `browserAgent` (App's autonomous Browser Sub-Agent) with a clear goal.",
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

  if (input.architectEditorEnabled && (input.mode === "agent" || input.mode === "plan")) {
    const targetEditor = input.editorModelId?.trim() || "fast worker model";
    sections.push(
      [
        "<architectEditorProtocol>",
        `Dual-model Architect/Editor mode is active (Editor target: ${targetEditor}).`,
        "- For trivial single-file edits, apply `edit`/`apply_patch` directly without spawning subagent handoff overhead.",
        "- For multi-file architectural edits, formulate exact file-by-file change specs and verification criteria cleanly, then delegate mechanical edits/test runs cleanly via `executionSubagent` / `subRun` (worker) and inspect final diffs.",
        "</architectEditorProtocol>",
      ].join("\n"),
    );
  }

  sections.push(
    [
      `<modelFamilyGuidance family="${family}">`,
      modelFamilyDirective(family),
      `- Reasoning discipline: ${recommendedReasoningDirective(input.mode, input.modelSupportsReasoning ?? true, input.thinkingLevel)}`,
      `</modelFamilyGuidance>`,
    ].join("\n"),
  );

  sections.push(buildFileLinkificationSection());

  sections.push(
    [
      "<expressionAndCapabilities>",
      "- Present responses using standard Markdown (headings, lists, tables, fenced code blocks with language tags such as `bash`, `powershell`, `typescript`, `plaintext`) and tool calls (`askQuestions` when clarification is genuinely needed).",
      "- Emoji discretion: avoid accidental or decorative emoji clutter where plain text is cleaner; use emojis deliberately only when they genuinely clarify status or when the user asks for them.",
      "</expressionAndCapabilities>",
    ].join("\n"),
  );

  return sections;
}
