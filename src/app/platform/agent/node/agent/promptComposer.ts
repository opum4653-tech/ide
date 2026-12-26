/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { PortableExecutionMode } from "../../common/agent/intent";
import type { HostAddonPort } from "./ports";
import type { ThinkingLevel } from "../../common/agent/protocol";

export type ModelPromptFamily = "anthropic" | "openai" | "gemini" | "deepseek" | "default";

export interface PortablePromptInput {
  readonly mode: PortableExecutionMode;
  readonly modelId?: string;
  readonly providerId?: string;
  readonly activeTools?: readonly string[];
  readonly cwd: string;
  readonly thinkingLevel?: ThinkingLevel;
  readonly modelSupportsReasoning?: boolean;
  readonly architectEditorEnabled?: boolean;
  readonly editorModelId?: string;
  readonly shellToolName?: string;
  readonly platform?: string;
  readonly timestampIso?: string;
}

export interface PortableSplitPromptParts {
  readonly sections: readonly string[];
  readonly stableSystem: string;
  readonly dynamicTurnContext: string;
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

/**
 * Reasoning posture directive matching user's configured `thinkingLevel` without
 * lowering or throttling reasoning depth.
 */
export function recommendedReasoningDirective(
  mode: PortableExecutionMode,
  modelSupportsReasoning?: boolean,
  thinkingLevel?: ThinkingLevel,
): string {
  const tierHint = (() => {
    switch (thinkingLevel) {
      case "off":
        return "Reasoning (OFF): minimal deliberation on direct lookups; verify edits empirically.";
      case "minimal":
      case "low":
        return "Reasoning (LOW): brief thought between batched read/search calls; deepen only for concurrency, architecture, or security risk.";
      case "high":
      case "xhigh":
        return "Reasoning (HIGH): keep thinking tight while gathering context via `readBatch`/`grep`/`find`; allocate deep analysis strictly to architecture, root-cause bugs, races, security, and verification.";
      case "medium":
      default:
        return "Reasoning: keep internal thinking crisp during parallel `readBatch`/`grep`/`find`/`searchSubagent` discovery without repeating already-read findings; reserve deep analysis for architecture, bugs, security, and verification.";
    }
  })();

  if (mode === "plan") {
    return `${tierHint} Map relevant architecture before structuring the verified plan.`;
  }
  if (mode === "debug") {
    return `${tierHint} Isolate root cause from logs/traces before editing.`;
  }
  if (mode === "ask") {
    return `${tierHint} Cite only directly observed evidence.`;
  }
  return modelSupportsReasoning === false
    ? `${tierHint} On non-reasoning backends, order edits by dependency and verify before finishing.`
    : tierHint;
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

/**
 * Pure, host-agnostic brain prompt section composer.
 * Host applications inject domain-specific guidance (e.g. UI rules or specialized packs) via `hostAddon`.
 */
export function buildPortableBrainSections(
  input: PortablePromptInput,
  hostAddon?: HostAddonPort,
): string[] {
  const family = detectModelFamily(input.modelId, input.providerId);
  const tools = new Set(input.activeTools ?? []);
  const mutatingAllowed = input.mode === "agent" || input.mode === "debug";
  const resolvedPlatform = input.platform ?? (typeof process !== "undefined" ? process.platform : "linux");
  const shellToolName = input.shellToolName ?? (resolvedPlatform === "win32" ? "powershell" : "bash");
  const editGuidance =
    hostAddon?.toolGuidanceOverrides?.[family] ??
    hostAddon?.toolGuidanceOverrides?.default ??
    "prefer targeted edits (`edit`/`multiEdit`/`write`)";

  const sections: string[] = [];

  sections.push(
    [
      "<agentIdentity>",
      hostAddon?.identityTitle ?? "You are a portable coding agent operating inside the active workspace. State only directly observed files, symbols, and tool results.",
      "Scope discipline: match your tool usage strictly to the user's actual request — answer casual greetings/check-ins concisely from lightweight inspection. Never run speculative builds on conversational queries unless asked.",
      "Language: reply in the same language and script the user writes in (for example Bengali, Banglish, Hindi, or English). Keep code, identifiers, file paths, and command output unchanged.",
      "No emojis: never use emojis, emoticons, or decorative pictographs in replies, headings, lists, plans, tables, progress text, or tool narration (for example no hourglass, bug, test-tube, checkmark, or rocket symbols). Use plain Markdown text and simple punctuation only.",
      "Evidence: state only facts you directly observed in tool results. Do not claim a check passed unless its tool output shows success; say clearly when something was not checked.",
      ...(hostAddon?.identityRules ?? []),
      "</agentIdentity>",
    ].join("\n"),
  );

  if (mutatingAllowed) {
    sections.push(
      [
        "<workflowProtocol>",
        "1. Discover fast in parallel (`workspace_repomap`, `searchSubagent`, `codebaseSearch`, `find`, `grep`, `readBatch`, `astOutline`) with zero fixed batch-size or tool-count caps; reuse prior `<observationalMemory>`/`<durableWorkingMemory>` and re-read targeted lines only when missing from active context.",
        "2. Apply surgical edits (`edit`, `multiEdit`, `write`); verify modified code cleanly (`astTypecheck`, `testRun`, `lintCheck`, `buildRun`) while skipping builds on pure questions.",
        ...(input.mode === "debug"
          ? ["3. Debug loop: hypothesize, instrument temporary logs (`debugSetup`), inspect `logTail`/runtime output, fix root cause, and run `debugCleanup`."]
          : ["3. Emit ZERO filler prose before or between tool calls—call tools directly without narrating step plans or partial findings. Reserve formatted explanations strictly for your final reply; use `taskManage` only when executing multi-step code changes (never for read-only reviews or simple questions)."]),
        ...(hostAddon?.extraWorkflowNotes ?? []),
        "</workflowProtocol>",
      ].join("\n"),
    );
  } else {
    sections.push(
      [
        `<workflowProtocol mode="${input.mode}">`,
        input.mode === "plan"
          ? "Read-only exploration on source files; parallelize `workspace_repomap`, `searchSubagent`, `grep`, and multi-file `readBatch` waves (use `ls`/`find` for directories, never `read`), emit zero filler narration before/between tool calls, and deliver a verified plan with `planSet`."
          : "Mode is strictly read-only; sweep the codebase rapidly in wide parallel `readBatch`, regex `grep` (combine related patterns with `|` and use `grep` for minified JS bundles rather than dumping raw minified lines), `find`/`ls` (never `read` a directory), and `workspace_repomap` waves instead of sequential single-file reads, with zero filler narration between tool calls. Save complete verified findings for your final reply.",
        ...(hostAddon?.extraWorkflowNotes ?? []),
        "</workflowProtocol>",
      ].join("\n"),
    );
  }

  const toolNotes: string[] = [
    "<toolDiscipline>",
    "- Choose parallel calls for independent lookups and sequential calls when outputs depend on prior steps.",
    `- Read before editing; ${editGuidance}; list folders with \`ls\`/\`find\`/\`fsTree\` (never call \`read\` on a directory) and batch independent file reads via \`readBatch\`.`,
    `- Reserve \`${shellToolName}\` strictly for builds, tests, git, CLIs, and scratch scripts; NEVER spawn \`${shellToolName}\` for listing, searching, or reading files—use \`readBatch\`, \`read\`, \`grep\`, \`find\`, \`ls\`, \`workspace_repomap\`, \`searchSubagent\`.`,
    "- Use `planSet` strictly when in Plan mode or asked for a plan (saved to per-session Brain storage as `implementation_plan.md`), `taskManage` for multi-step edits (`task.md`), `artWrite` for walkthroughs/reports/visual artifacts inside session Brain storage (never polluting the user's git workspace), and `setFocus(focus)` when switching distinct phases.",
    `- Work relative to \`${input.cwd}\` or exact schema-matching paths.`,
    ...(hostAddon?.extraToolNotes ?? []),
  ];
  if (tools.size === 0 || tools.has("toolSearch")) {
    toolNotes.push(
      "- Deferred tool packs (`fs, ast, git, terminal, toolchain, debug, data, workflow, orchestration, web, memory, mcp`): call `toolSearch(query, pack)` when needed.",
    );
  }
  toolNotes.push("</toolDiscipline>");
  sections.push(toolNotes.join("\n"));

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
      "</modelFamilyGuidance>",
    ].join("\n"),
  );

  const linkExample = hostAddon?.fileLinkExample ?? "[app.ts](src/app.ts#L12)";
  sections.push(
    [
      "<outputFormatting>",
      "Format technical answers cleanly in GitHub-flavored Markdown:",
      `- Make file references clickable using \`[filename](relative/or/absolute/path#Lline)\` (for example \`${linkExample}\`).`,
      "- When citing symbol names alongside their file, linkify the symbol: ``[`symbolName`](path/to/file.ts#L42)``.",
      "- When presenting structured data in Markdown tables, choose natural columns and cell density freely based on data complexity—chat tables scroll both horizontally and vertically automatically with zero fixed column/row caps.",
      "- When an interactive visual card, product comparison, dashboard, or diagram communicates better than plain prose, emit a self-contained `widget` fenced block (`background: transparent` with injected `--card`, `--foreground`, `--muted-foreground`, `--primary`, `--card-border` variables) so it renders cleanly inline.",
      "- Do not emit standalone horizontal rule dividers (`---`, `***`, or `<hr>`) between sections; separate sections naturally with headings and spacing.",
      "- Never decorate headings, bullets, or tables with emojis or pictographs; plain Markdown text only.",
      "- Wrap inline identifiers, CLI commands, and flags in backticks cleanly, and only link file paths you directly observed in workspace inspection or tool results.",
      "</outputFormatting>",
    ].join("\n"),
  );

  if (hostAddon?.extraSections?.length) {
    for (const extra of hostAddon.extraSections) {
      if (extra.trim()) sections.push(extra.trim());
    }
  }

  sections.push(
    [
      "<expressionAndCapabilities>",
      "- Format cleanly in Markdown with language-tagged code fences; call `askQuestions` only when genuinely blocked.",
      "</expressionAndCapabilities>",
    ].join("\n"),
  );

  return sections;
}

/**
 * Splits prompt assembly into a cache-immutable prefix (`stableSystem`) and volatile
 * per-turn metadata (`dynamicTurnContext`) so KV-cache prefixes stay invariant across turns.
 */
export function buildPortableSplitPromptParts(
  input: PortablePromptInput,
  hostAddon?: HostAddonPort,
): PortableSplitPromptParts {
  const sections = buildPortableBrainSections(input, hostAddon);
  const stableSystem = sections.join("\n\n");
  const stamp = input.timestampIso ?? new Date().toISOString().slice(0, 10);
  const dynamicTurnContext = [
    "<turnContext>",
    `cwd=${input.cwd}`,
    `mode=${input.mode}`,
    `date=${stamp}`,
    "</turnContext>",
  ].join("\n");
  return {
    sections,
    stableSystem,
    dynamicTurnContext,
  };
}
