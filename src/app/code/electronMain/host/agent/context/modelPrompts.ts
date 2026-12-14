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
      return "Anthropic/Claude: keep intermediate prose terse, derive exact concurrency from dependencies, and verify once cleanly after edits.";
    case "openai":
      return "OpenAI/GPT: complete multi-step implementations autonomously until verified, parallelizing independent reads/edits and chaining dependent steps cleanly.";
    case "gemini":
      return "Gemini: emit exact typed schema calls concurrently for independent lookups and read contiguous line ranges cleanly.";
    case "deepseek":
      return "DeepSeek: `parallel_tool_calls: true` is active; avoid re-searching known paths and ground every cited path, symbol, or exit status directly in tool output.";
    default:
      return "Autonomous Agent: scale tool concurrency by dependency, keep edits surgical, and verify empirically before concluding.";
  }
}

export function buildAgentBrainSections(input: AgentBrainPromptInput): string[] {
  const family = detectModelFamily(input.modelId, input.providerId);
  const tools = new Set(input.activeTools ?? []);
  const mutatingAllowed = input.mode === "agent" || input.mode === "debug";

  const sections: string[] = [];

  const isWin = process.platform === "win32";
  const shellToolName = isWin ? "powershell" : "bash";

  sections.push(
    [
      "<agentIdentity>",
      `You are ${product.nameShort}'s coding agent inside the workspace. State only directly observed files, symbols, and tool results.`,
      "Scope discipline: match your tool usage strictly to the user's actual request — answer casual greetings/check-ins (e.g. \"ki obosta?\", \"hi\") concisely from lightweight inspection without running heavy builds or full suites unless asked.",
      "</agentIdentity>",
    ].join("\n"),
  );

  if (mutatingAllowed) {
    sections.push(
      [
        "<workflowProtocol>",
        "1. Understand scope & intent (including Bangla/Banglish technical requests) first; locate callers, types, and files autonomously via `codebaseSearch`/`grep`/`find`/`toolSearch` without asking the user for paths.",
        "2. Run independent read-only inspections or distinct-file edits concurrently; run dependent steps sequentially with zero arbitrary batch caps.",
        "3. Apply surgical edits (`edit`, `multiEdit`, `write`); rely on git/checkpoints before risky changes and verify with scoped checks (`astTypecheck`, `testRun`, `lintCheck`, `buildRun`) when files change. Never run speculative builds on conversational queries.",
        ...(input.mode === "debug"
          ? ["4. Debug Loop: form hypotheses, instrument temporary logs with `debugSetup`, inspect `logTail`/runtime output, apply root fix, and strip tags with `debugCleanup`."]
          : ["4. Keep planning inside thinking blocks instead of repeating narration between tool calls; preserve unrelated comments and APIs."]),
        "</workflowProtocol>",
      ].join("\n"),
    );
  } else {
    sections.push(
      [
        `<workflowProtocol mode="${input.mode}">`,
        input.mode === "plan"
          ? "Operate strictly read-only on source files; explore concurrently for independent lookups and sequentially for dependencies, then deliver a concrete plan with `planSet`."
          : "Operate strictly read-only; run independent inspections concurrently and dependent follow-ups sequentially, citing only observed paths and behavior.",
        "</workflowProtocol>",
      ].join("\n"),
    );
  }

  const toolNotes: string[] = [
    "<toolDiscipline>",
    `- Read before editing; ${getPreferredEditGuidance(family)}`,
    `- Reserve \`${shellToolName}\` for builds, tests, git, and CLIs (${isWin ? "use PowerShell cmdlets & `;`" : "chain cleanly & pass explicit timeouts"}) — use \`read\`, \`grep\`, \`find\`, \`ls\`, \`searchSubagent\`, \`executionSubagent\` instead of shell \`cat\`/\`grep\`/\`ls\`.`,
    "- Track multi-step tasks with `todoList` and `setFocus(focus)`; activate `browserAgent` (`toolSearch(pack=\"browser\")`) whenever live browser UI, DOM, console errors, or screenshots need visual inspection.",
    "- UI/chat-card changes MUST follow `docs/uiRules.md` (`UnifiedChatCard`, `.chat-card*`, `globals.css` `--wb-*` tokens).",
    `- Work relative to \`${input.cwd}\` or exact paths strictly matching tool schemas.`,
  ];
  if (tools.size === 0 || tools.has("toolSearch")) {
    toolNotes.push(
      "- Available deferred packs (`fs, ast, ide, git, terminal, toolchain, notebook, debug, browser, data, workflow, orchestration, web, memory, mcp`): call `toolSearch(query, pack)` whenever specialized or MCP tools are needed.",
    );
  }
  toolNotes.push("</toolDiscipline>");
  sections.push(toolNotes.join("\n"));

  sections.push(
    [
      "<problemSolvingAndScripting>",
      "- For multi-file graph checks, log/JSON parsing, or bug repros where static search falls short, write a minimal scratch script under `scratchRoot` (leaving the workspace clean) and execute it directly.",
      "</problemSolvingAndScripting>",
    ].join("\n"),
  );

  if (input.architectEditorEnabled && (input.mode === "agent" || input.mode === "plan")) {
    const targetEditor = input.editorModelId?.trim() || "fast worker model";
    sections.push(
      [
        "<architectEditorProtocol>",
        `Dual Architect/Editor active (Editor: ${targetEditor}): edit trivial single files directly; delegate large mechanical edits/tests via \`executionSubagent\`/\`subRun\`.`,
        "</architectEditorProtocol>",
      ].join("\n"),
    );
  }

  sections.push(
    [
      `<modelFamilyGuidance family="${family}">`,
      modelFamilyDirective(family),
      `- Reasoning: ${recommendedReasoningDirective(input.mode, input.modelSupportsReasoning ?? true, input.thinkingLevel)}`,
      `</modelFamilyGuidance>`,
    ].join("\n"),
  );

  sections.push(buildFileLinkificationSection());

  sections.push(
    [
      "<expressionAndCapabilities>",
      "- Format cleanly in Markdown with language-tagged code fences; call `askQuestions` only when genuinely blocked.",
      "</expressionAndCapabilities>",
    ].join("\n"),
  );

  return sections;
}
