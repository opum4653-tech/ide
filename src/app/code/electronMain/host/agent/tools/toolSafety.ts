/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ToolDefinition } from "@earendil-works/pi-coding-agent";
import {
  classifyToolSecurityRisk,
  extractActionSummary,
  hasOwnSummaryProperty,
  normalizeToolArgumentsAgainstSchema,
  withOptionalSummarySchema,
  type JsonObjectSchema,
} from "@app/sdk";
import { auditTrail } from "../../../audit/auditLog";
import { truncateDocumentBlocks } from "../context/documents/documentTruncator";
import { getSharedResourceLockManager } from "../mainAgent/core/resourceLocks";
import {
  MAX_BULKY_TOOL_OUTPUT_CHARS,
  MAX_BULKY_TOOL_OUTPUT_LINES,
  MAX_TOOL_OUTPUT_CHARS,
  MAX_TOOL_OUTPUT_LINES,
  compressSequentialLineAnchors,
  spillAndBoundToolOutput,
} from "./toolOutput";

export type ToolAccessLevel = "readonly" | "write" | "exec" | "network" | "destructive";

const TOOL_SAFETY_MAP = new Map<string, ToolAccessLevel>([
  // Existing core & built-in tools
  ["read", "readonly"],
  ["grep", "readonly"],
  ["find", "readonly"],
  ["ls", "readonly"],
  ["write", "write"],
  ["edit", "write"],
  ["multiEdit", "write"],
  ["bash", "exec"],
  ["powershell", "exec"],
  ["apply_patch", "write"],
  ["apply_command", "exec"],
  ["git_status", "readonly"],
  ["git_diff", "readonly"],
  ["git_log", "readonly"],
  ["workspace_diagnostics", "readonly"],
  ["workspace_repomap", "readonly"],
  ["impactAnalysis", "readonly"],
  ["web_search", "network"],
  ["web_fetch", "network"],
  ["memory_save", "write"],
  ["memory_recall", "readonly"],
  ["memory", "write"],
  ["memoryResolveUri", "readonly"],
  ["knowledgeManage", "write"],
  ["toolSearch", "readonly"],
  ["todoList", "write"],
  ["askQuestions", "readonly"],
  ["setFocus", "readonly"],
  ["switchAgent", "write"],
  ["openEditors", "readonly"],
  ["searchResults", "readonly"],
  ["terminalSelection", "readonly"],
  ["terminalLastCommand", "readonly"],
  ["workspaceSymbols", "readonly"],
  ["notebookSummary", "readonly"],
  ["notebookCellOutput", "readonly"],
  ["notebookCreate", "write"],
  ["notebookEdit", "write"],
  ["notebookRunCell", "exec"],
  ["projectSetupInfo", "readonly"],
  ["newWorkspace", "write"],
  ["vscodeApiDocs", "readonly"],
  ["marketplaceSearch", "readonly"],
  ["pluginInstall", "write"],
  ["ideCommand", "readonly"],
  ["codebaseSearch", "readonly"],
  ["searchSubagent", "readonly"],
  ["executionSubagent", "exec"],
  ["testFailure", "readonly"],
  ["httpProbe", "network"],
  ["monoGraph", "readonly"],
  ["dbgAttach", "exec"],
  ["debugSetup", "write"],
  ["debugCleanup", "write"],
  ["worktreeRace", "exec"],
  ["diffReview", "readonly"],
  ["mcpListResources", "readonly"],
  ["mcpReadResource", "readonly"],
  ["mcpListPrompts", "readonly"],
  ["mcpGetPrompt", "readonly"],

  // Phase 1: Filesystem, Archives & Documents
  ["fsStat", "readonly"],
  ["fsTree", "readonly"],
  ["fsCopy", "write"],
  ["fsMove", "write"],
  ["fsTrash", "destructive"],
  ["fsRenameBatch", "write"],
  ["fsHash", "readonly"],
  ["fsDiff", "readonly"],
  ["compareFiles", "readonly"],
  ["dirCreate", "write"],
  ["viewImage", "readonly"],
  ["zipCreate", "write"],
  ["zipExtract", "write"],
  ["docRead", "readonly"],

  // Phase 2: TypeScript / Code Intelligence & AST
  ["astOutline", "readonly"],
  ["astDef", "readonly"],
  ["astRefs", "readonly"],
  ["astRenamePreview", "readonly"],
  ["astRename", "write"],
  ["astCalls", "readonly"],
  ["astTypecheck", "readonly"],
  ["astImports", "write"],
  ["astDeadCode", "readonly"],
  ["astFnBody", "readonly"],
  ["codeFormat", "write"],

  // Phase 3: Git Workflow
  ["gitBranches", "readonly"],
  ["gitBranch", "write"],
  ["gitSwitch", "write"],
  ["gitStage", "write"],
  ["gitCommit", "write"],
  ["gitStash", "write"],
  ["gitBlame", "readonly"],
  ["gitSearch", "readonly"],
  ["gitConflicts", "readonly"],
  ["gitWorktree", "write"],
  ["gitRemote", "network"],
  ["githubRepo", "network"],
  ["scmChanges", "readonly"],

  // Phase 4: Terminal, PTY & Process Control
  ["ptySpawn", "exec"],
  ["ptySend", "exec"],
  ["ptyRead", "readonly"],
  ["ptyList", "readonly"],
  ["ptyKill", "exec"],
  ["procList", "readonly"],
  ["procKill", "destructive"],
  ["portCheck", "readonly"],
  ["envRead", "readonly"],
  ["bgStart", "exec"],
  ["bgLogs", "readonly"],

  // Phase 5: Build, Tests, Lint & Packages
  ["testFind", "readonly"],
  ["testRun", "exec"],
  ["covRead", "readonly"],
  ["buildRun", "exec"],
  ["lintCheck", "exec"],
  ["lintFix", "write"],
  ["pkgInfo", "readonly"],
  ["pkgOutdated", "network"],
  ["pkgInstall", "exec"],
  ["pkgAudit", "network"],
  ["monoGraph", "readonly"],
  ["taskList", "readonly"],
  ["taskCreate", "write"],
  ["taskRun", "exec"],
  ["taskOutput", "readonly"],
  ["watchStart", "exec"],
  ["watchStatus", "readonly"],
  ["watchStop", "write"],

  // Phase 6: Live Debugger & Crash Forensics
  ["dbgAttach", "exec"],
  ["debugSetup", "write"],
  ["debugCleanup", "write"],
  ["worktreeRace", "exec"],
  ["diffReview", "readonly"],
  ["dbgBreak", "write"],
  ["dbgStep", "exec"],
  ["dbgStack", "readonly"],
  ["dbgEval", "readonly"],
  ["logTail", "readonly"],
  ["stackParse", "readonly"],
  ["cpuProf", "exec"],
  ["heapSnap", "readonly"],
  ["httpProbe", "network"],
  ["crashBundle", "readonly"],

  // Phase 7: Autonomous Browser Sub-Agent & Internal Chromium/CDP Capabilities
  ["browserAgent", "exec"],
  ["browser_navigate", "write"],
  ["browser_go_back", "write"],
  ["browser_go_forward", "write"],
  ["browser_reload", "write"],
  ["browser_new_tab", "write"],
  ["browser_switch_tab", "write"],
  ["browser_close_tab", "write"],
  ["browser_get_tabs", "readonly"],
  ["browser_get_snapshot", "readonly"],
  ["browser_get_dom", "readonly"],
  ["browser_get_accessibility_tree", "readonly"],
  ["browser_click", "write"],
  ["browser_type", "write"],
  ["browser_fill", "write"],
  ["browser_select", "write"],
  ["browser_press_key", "write"],
  ["browser_scroll", "write"],
  ["browser_screenshot", "readonly"],
  ["browser_get_element_info", "readonly"],
  ["browser_get_links", "readonly"],
  ["browser_get_forms", "readonly"],
  ["browser_get_page_metadata", "readonly"],
  ["browser_get_network", "readonly"],
  ["browser_get_console", "readonly"],
  ["browser_get_performance", "readonly"],
  ["browser_get_storage", "readonly"],
  ["browser_get_cookies", "readonly"],
  ["browser_download", "write"],
  ["browser_find_in_page", "readonly"],
  ["browser_execute_script", "write"],
  ["browser_wait_for_navigation", "readonly"],
  ["browser_get_page_errors", "readonly"],
  ["browser_hover", "write"],
  ["browser_drag", "write"],
  ["browser_upload_file", "write"],
  ["browser_set_viewport", "write"],
  ["browser_set_network_conditions", "write"],
  ["browser_get_response_body", "readonly"],
  ["browser_get_styles", "readonly"],
  ["browser_highlight_element", "readonly"],
  ["browser_set_storage", "write"],
  ["browser_clear_site_data", "write"],
  ["browser_wait_for_response", "readonly"],
  ["browser_open_devtools", "write"],
  ["browser_review_audit", "readonly"],
  ["browser_get_page_source", "readonly"],
  ["browser_list_page_resources", "readonly"],
  ["browser_get_resource_content", "readonly"],

  // Phase 8: SQLite, Config & API Testing
  ["dbSchema", "readonly"],
  ["dbQuery", "readonly"],
  ["dbExec", "write"],
  ["cfgQuery", "readonly"],
  ["cfgPatch", "write"],
  ["envCheck", "readonly"],
  ["apiCall", "network"],
  ["gqlCall", "network"],
  ["rxTest", "readonly"],
  ["cronNext", "readonly"],
  ["sshCheck", "readonly"],

  // Phase 9: Plans, Checkpoints, Artifacts & Session Workflow
  ["planSet", "write"],
  ["planGet", "readonly"],
  ["submitPlan", "write"],
  ["ckptSave", "write"],
  ["ckptDiff", "readonly"],
  ["ckptLoad", "destructive"],
  ["artWrite", "write"],
  ["artRead", "readonly"],
  ["taskSet", "write"],
  ["taskWrite", "write"],
  ["taskUpdate", "write"],
  ["taskComplete", "write"],
  ["taskCheck", "readonly"],
  ["sessExport", "write"],
  ["sessFork", "write"],
  ["ctxPin", "write"],

  // Phase 10: Knowledge, Skills, Subagents & Orchestration
  ["codeRank", "readonly"],
  ["codeMode", "readonly"],
  ["dtsLookup", "readonly"],
  ["skillRead", "readonly"],
  ["skillWrite", "write"],
  ["subRun", "exec"],
  ["subWait", "readonly"],
  ["swarmRun", "exec"],
  ["swarmWorktree", "exec"],
  ["swarmMerge", "exec"],
  ["ctxCompact", "write"],
  ["verifyGate", "exec"],

  // Integrated Continuity, Review & Workspace Workflow Tools
  ["taskNote", "write"],
  ["historySearch", "readonly"],
  ["historyRead", "readonly"],
  ["presentFiles", "readonly"],
  ["inspectRunStatus", "readonly"],
  ["listUploadedFiles", "readonly"],
  ["reviewSkillPackage", "readonly"],
  ["batchTask", "exec"],
  ["astReplaceSymbolBody", "write"],
  ["astInsertAfterSymbol", "write"],
  ["astInsertBeforeSymbol", "write"],
  ["fsReplaceInFiles", "write"],
  ["projectOnboard", "write"],
  ["projectMemoryList", "readonly"],
  ["projectMemoryWrite", "write"],
  ["projectMemoryRead", "readonly"],
  ["projectMemoryEdit", "write"],
  ["projectMemoryDelete", "write"],
  ["inspectContextBreakdown", "readonly"],
  ["sessionSearch", "readonly"],
  ["kanbanManage", "write"],
  ["multiPerspectiveReview", "readonly"],
]);

const FALLBACK_READONLY_RE =
  /(^|[_:.])(read|glob|grep|search|list|find|snapshot|describe|status|info|usage|history|preview|query|fetch|export|view)|(^(fsStat|fsTree|fsHash|fsDiff|docRead|astOutline|astDef|astRefs|astRenamePreview|astCalls|astTypecheck|astDeadCode|astFnBody|gitBranches|gitBlame|gitSearch|gitConflicts|ptyRead|ptyList|procList|portCheck|envRead|bgLogs|testFind|covRead|pkgInfo|monoGraph|dbgStack|dbgEval|logTail|stackParse|heapSnap|crashBundle|browser_get_tabs|browser_get_snapshot|browser_get_dom|browser_get_accessibility_tree|browser_screenshot|browser_get_element_info|browser_get_links|browser_get_forms|browser_get_page_metadata|browser_get_network|browser_get_console|browser_get_performance|browser_get_storage|browser_get_cookies|browser_find_in_page|browser_wait_for_navigation|browser_get_page_errors|browser_get_response_body|browser_get_styles|browser_highlight_element|browser_wait_for_response|browser_review_audit|dbSchema|dbQuery|cfgQuery|envCheck|rxTest|cronNext|sshCheck|planGet|ckptDiff|artRead|codeRank|dtsLookup|skillRead|subWait|taskCheck|codeMode)$)/i;

export function registerToolSafetyLevel(toolName: string, level: ToolAccessLevel): void {
  TOOL_SAFETY_MAP.set(toolName, level);
}

export function getToolAccessLevel(toolName: string): ToolAccessLevel {
  const mapped = TOOL_SAFETY_MAP.get(toolName);
  if (mapped) return mapped;
  return FALLBACK_READONLY_RE.test(toolName) ? "readonly" : "exec";
}

export function isToolReadonly(toolName: string): boolean {
  return getToolAccessLevel(toolName) === "readonly";
}

export interface GuardedToolSpec {
  name: string;
  label: string;
  description: string;
  promptSnippet?: string;
  access: ToolAccessLevel;
  executionMode?: "parallel" | "sequential";
  timeoutMs?: number;
  parameters: Record<string, unknown>;
  execute: (
    toolCallId: string,
    params: Record<string, unknown>,
    signal?: AbortSignal,
    onUpdate?: (update: unknown) => void,
    ctx?: unknown,
  ) => Promise<{
    content: Array<
      | { type: "text"; text: string }
      | { type: "image"; data: string; mimeType: string }
    >;
    details?: Record<string, unknown>;
  }>;
}

export function truncateToolText(text: string, maxChars = MAX_TOOL_OUTPUT_CHARS): string {
  if (text.length <= maxChars) return text;
  const lines = text.split("\n");
  if (lines.length > 16) {
    const res = truncateDocumentBlocks(
      lines.map((l) => `${l}\n`),
      { maxChars, keepFirst: 25, keepLast: 25 },
    );
    return res.blocks.join("").trimEnd();
  }
  const omitted = text.length - maxChars;
  return `${text.slice(0, maxChars)}\n\n... [truncated ${omitted} characters]`;
}

export function registerGuardedTool(pi: ExtensionAPI, spec: GuardedToolSpec): void {
  const api = pi as unknown as {
    registerTool?: (def: ToolDefinition | Record<string, unknown>) => void;
  };
  if (typeof api.registerTool !== "function") return;
  registerToolSafetyLevel(spec.name, spec.access);

  const timeoutMs =
    spec.timeoutMs === 0 || spec.timeoutMs === Infinity
      ? undefined
      : (spec.timeoutMs ?? 60_000);
  const resolvedExecutionMode =
    spec.executionMode ?? (spec.access === "readonly" || spec.access === "network" ? "parallel" : "sequential");
  const baseSchema = spec.parameters as JsonObjectSchema;
  const ownSummaryParam = hasOwnSummaryProperty(baseSchema);
  api.registerTool({
    name: spec.name,
    label: spec.label,
    description: spec.description,
    promptSnippet: spec.promptSnippet ?? spec.description,
    executionMode: resolvedExecutionMode,
    parameters: withOptionalSummarySchema(baseSchema) as ToolDefinition["parameters"],
    execute: async (
      toolCallId: string,
      params: unknown,
      signal?: AbortSignal,
      onUpdate?: (update: unknown) => void,
      ctx?: unknown,
    ) => {
      const controller = new AbortController();
      const onParentAbort = () => controller.abort();
      if (signal) {
        if (signal.aborted) controller.abort();
        else signal.addEventListener("abort", onParentAbort, { once: true });
      }
      const timer = timeoutMs !== undefined ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
      const startedAt = Date.now();
      const rawInput = (params && typeof params === "object" && !Array.isArray(params) ? params : {}) as Record<string, unknown>;
      const input = normalizeToolArgumentsAgainstSchema(rawInput, baseSchema);
      const { summary: actionSummary } = extractActionSummary(spec.name, input, ownSummaryParam);
      const security = classifyToolSecurityRisk(spec.name, spec.access, input);
      try {
        onUpdate?.({
          status: "running",
          tool: spec.name,
          startedAt,
          actionSummary,
          securityRisk: security.risk,
          ...(security.reason ? { securityReason: security.reason } : {}),
        });
        const ctxCwd = (ctx as { cwd?: string } | undefined)?.cwd ?? process.cwd();
        const result = await Promise.race([
          getSharedResourceLockManager().withToolLocks(
            spec.name,
            input,
            ctxCwd,
            () => spec.execute(toolCallId, input, controller.signal, onUpdate, ctx),
            controller.signal,
          ),
          new Promise<never>((_, reject) => {
            controller.signal.addEventListener(
              "abort",
              () =>
                reject(
                  new Error(
                    timeoutMs !== undefined
                      ? `${spec.name} aborted or exceeded timeout (${timeoutMs}ms)`
                      : `${spec.name} aborted`,
                  ),
                ),
              { once: true },
            );
          }),
        ]);
        const isBulkyTool =
          spec.access === "exec" ||
          spec.access === "network" ||
          spec.name.startsWith("mcp") ||
          spec.name.includes("__") ||
          spec.name === "logTail" ||
          spec.name === "bgLogs";
        const spillChars = isBulkyTool ? MAX_BULKY_TOOL_OUTPUT_CHARS : MAX_TOOL_OUTPUT_CHARS;
        const spillLines = isBulkyTool ? MAX_BULKY_TOOL_OUTPUT_LINES : MAX_TOOL_OUTPUT_LINES;
        const spilledFiles: string[] = [];
        const normalizedContent = await Promise.all(
          (result.content ?? []).map(async (item) => {
            if (item.type === "image") {
              return {
                type: "image" as const,
                data: String(item.data ?? ""),
                mimeType: String(item.mimeType ?? "image/png"),
              };
            }
            const rawText = spec.name === "read" ? compressSequentialLineAnchors(String(item.text ?? "")) : String(item.text ?? "");
            const spilled = await spillAndBoundToolOutput(rawText, {
              maxChars: spillChars,
              maxLines: spillLines,
              formatTruncated: (raw, limit) => truncateToolText(raw, limit),
            });
            if (spilled.outputPath) spilledFiles.push(spilled.outputPath);
            return {
              type: "text" as const,
              text: spilled.text,
            };
          }),
        );
        const completedAt = Date.now();
        const durationMs = Math.max(0, completedAt - startedAt);
        void auditTrail.record({
          event: "tool",
          outcome: "success",
          source: "main",
          subject: spec.name,
          detail: { access: spec.access, durationMs, toolCallId },
        }).catch((error: unknown) => console.warn("[tool-safety] audit record failed", error));
        return {
          content: normalizedContent,
          details: {
            ...(result.details ?? {}),
            access: spec.access,
            startedAt,
            completedAt,
            durationMs,
            actionSummary,
            securityRisk: (result.details?.securityRisk as string | undefined) ?? security.risk,
            ...((result.details?.securityReason ?? security.reason)
              ? { securityReason: (result.details?.securityReason as string | undefined) ?? security.reason }
              : {}),
            ...(spilledFiles.length > 0 ? { fullOutputPath: spilledFiles[0], truncated: true } : {}),
          },
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const completedAt = Date.now();
        const durationMs = Math.max(0, completedAt - startedAt);
        void auditTrail.record({
          event: "tool",
          outcome: "failure",
          source: "main",
          subject: spec.name,
          detail: { access: spec.access, reason: message, durationMs, toolCallId },
        }).catch((error: unknown) => console.warn("[tool-safety] audit record failed", error));
        return {
          content: [{ type: "text" as const, text: `${spec.name} error: ${message}` }],
          details: {
            ok: false,
            error: message,
            access: spec.access,
            startedAt,
            completedAt,
            durationMs,
            actionSummary,
            securityRisk: security.risk,
            ...(security.reason ? { securityReason: security.reason } : {}),
          },
        };
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener("abort", onParentAbort);
      }
    },
  });
}
