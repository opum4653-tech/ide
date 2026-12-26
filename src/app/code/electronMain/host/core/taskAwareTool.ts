/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ToolDefinition, ToolExecutionMode } from "@earendil-works/pi-coding-agent";
import { getSharedResourceLockManager } from "../../../../platform/agent/node/host/core/resourceLocks";

export type TaskSignalLookup = (toolCallId: string) => AbortSignal | undefined;
export type HarnessToolDefinition = ToolDefinition & {
   
  isConcurrencySafe?: (args: unknown) => boolean;
   
  timeoutMs?: number;
};

export type HarnessToolFailureCode =
  | "ABORTED"
  | "ABORTED_BEFORE_DISPATCH"
  | "TOOL_FAILURE"
  | "TOOL_TIMEOUT"
  | "TOOL_MIDDLEWARE_FAILURE"
  | "TOOL_REJECTED"
  | "INVALID_TOOL_OUTPUT";

type NinsorAgentToolResult = Awaited<ReturnType<ToolDefinition["execute"]>>;

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string" && error) return error;
  return "tool execution failed";
}

function textFromFeedback(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "tool execution blocked by plugin";
  const text = value.map((part) => {
    if (typeof part === "string") return part;
    if (!part || typeof part !== "object") return "";
    const candidate = part as Record<string, unknown>;
    return typeof candidate.text === "string" ? candidate.text : "";
  }).filter(Boolean).join("\n");
  return text || "tool execution blocked by plugin";
}

export function harnessToolErrorResult(code: HarnessToolFailureCode, message: string): NinsorAgentToolResult {
  const name = code === "ABORTED" || code === "ABORTED_BEFORE_DISPATCH" ? "AbortError" : "HarnessToolError";
  return {
    content: [{ type: "text", text: `Error: ${message}` }],
    details: { name, code, message },
    isError: true,
  } as NinsorAgentToolResult;
}

export function harnessToolFailureResult(error: unknown, fallbackCode: HarnessToolFailureCode = "TOOL_FAILURE"): NinsorAgentToolResult {
  return harnessToolErrorResult(fallbackCode, errorMessage(error));
}

export function normalizeHarnessToolResult(value: unknown): NinsorAgentToolResult {
  if (!value || typeof value !== "object") return harnessToolErrorResult("INVALID_TOOL_OUTPUT", "tool returned an invalid result");
  const candidate = value as Record<string, unknown>;
  if (!Array.isArray(candidate.content) || candidate.content.some((part) => !part || typeof part !== "object" || typeof (part as Record<string, unknown>).type !== "string")) {
    return harnessToolErrorResult("INVALID_TOOL_OUTPUT", "tool returned an invalid content result");
  }
  if (candidate.isError !== undefined && typeof candidate.isError !== "boolean") {
    return harnessToolErrorResult("INVALID_TOOL_OUTPUT", "tool returned an invalid isError flag");
  }
  return value as NinsorAgentToolResult;
}

export function normalizeHarnessPostResult(value: unknown, prior?: unknown): NinsorAgentToolResult {
  if (value === undefined) return normalizeHarnessToolResult(prior);
  if (value && typeof value === "object" && (value as Record<string, unknown>).kind === "block") {
    const decision = value as Record<string, unknown>;
    return harnessToolErrorResult("TOOL_REJECTED", textFromFeedback(decision.feedback ?? decision.message));
  }
  if (value && typeof value === "object" && (value as Record<string, unknown>).kind === "accept") {
    const decision = value as Record<string, unknown>;
    const accepted = normalizeHarnessToolResult(prior);
    if (Array.isArray(decision.content)) return { ...accepted, content: decision.content } as NinsorAgentToolResult;
    return accepted;
  }
  return normalizeHarnessToolResult(value);
}

function validateTimeout(timeoutMs: number | undefined): number | undefined {
  if (timeoutMs === undefined) return undefined;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error("Harness tool timeoutMs must be a positive finite number");
  }
  return timeoutMs;
}

const PARALLEL_SAFE_TOOLS = new Set([
  // Built-in filesystem / search tools
  "read",
  "grep",
  "find",
  "ls",
  "web_search",
  "web_fetch",
  // Built-in / guarded file mutations (serialized per-path via withFileMutationQueue / withMultiFileWriteLocks)
  "edit",
  "write",
  "multiEdit",
  "apply_patch",
  "taskManage",
  // Filesystem inspection & document reads
  "fsStat",
  "fsTree",
  "fsHash",
  "fsDiff",
  "docRead",
  // AST / Semantic / RepoMap / Search tools
  "astOutline",
  "astDef",
  "astRefs",
  "astCalls",
  "astFnBody",
  "astRenamePreview",
  "astTypecheck",
  "astDeadCode",
  "searchSubagent",
  "codebaseSearch",
  "codeRank",
  "dtsLookup",
  "skillRead",
  "toolSearch",
  // Git read-only tools
  "git_status",
  "git_diff",
  "git_log",
  "gitBranches",
  "gitBlame",
  "gitSearch",
  "gitConflicts",
  // RepoMap / Diagnostics / Test discovery / Read-only analysis
  "workspace_repomap",
  "impactAnalysis",
  "workspace_diagnostics",
  "testFind",
  "pkgInfo",
  "monoGraph",
  "covRead",
  "testFailure",
  "ckptDiff",
  "planGet",
  "artRead",
  "subWait",
  "memory_recall",
  // Debug / Data / Browser read-only inspection
  "procList",
  "logTail",
  "stackParse",
  "heapSnap",
  "crashBundle",
  "httpProbe",
  "dbSchema",
  "dbQuery",
  "cfgQuery",
  "envCheck",
  "rxTest",
  "cronNext",
  "sshCheck",
  "dbgStack",
  "dbgEval",
  "browser_get_tabs",
  "browser_get_snapshot",
  "browser_get_dom",
  "browser_get_accessibility_tree",
  "browser_get_element_info",
  "browser_get_links",
  "browser_get_forms",
  "browser_get_page_metadata",
  "browser_get_network",
  "browser_get_console",
  "browser_get_performance",
  "browser_get_storage",
  "browser_get_cookies",
  "browser_get_page_errors",
  "browser_get_response_body",
  "browser_get_styles",
  "browser_review_audit",
  "browser_get_page_source",
  "browser_list_page_resources",
  "browser_get_resource_content",
]);

export function toolExecutionMode(tool: HarnessToolDefinition): ToolExecutionMode {
  if (tool.executionMode === "parallel") return "parallel";
  if (tool.executionMode === "sequential") return "sequential";
  return PARALLEL_SAFE_TOOLS.has(tool.name) ? "parallel" : "sequential";
}

export function createTaskAwareTool(tool: HarnessToolDefinition, lookup: TaskSignalLookup): ToolDefinition {
  const timeoutMs = validateTimeout(tool.timeoutMs);
  return {
    ...tool,
    executionMode: toolExecutionMode(tool),
    async execute(toolCallId, params, signal, onUpdate, context) {
      const taskSignal = lookup(toolCallId);
      const sources = [taskSignal, signal].filter((candidate): candidate is AbortSignal => Boolean(candidate));
      if (sources.some((candidate) => candidate.aborted)) {
        return harnessToolErrorResult("ABORTED_BEFORE_DISPATCH", "tool call aborted before dispatch");
      }
      const needsController = sources.length > 0 || timeoutMs !== undefined;
      const controller = needsController ? new AbortController() : undefined;
      const executionSignal = controller?.signal ?? signal;
      let timedOut = false;
      let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
      const abort = (source: AbortSignal) => {
        if (!controller || controller.signal.aborted) return;
        controller.abort(source.reason);
      };
      const abortListeners = sources.map((source) => {
        const listener = () => abort(source);
        source.addEventListener("abort", listener, { once: true });
        return { source, listener };
      });
      if (controller && timeoutMs !== undefined) {
        timeoutHandle = setTimeout(() => {
          timedOut = true;
          controller.abort(new Error(`tool timed out after ${timeoutMs}ms`));
        }, timeoutMs);
      }
      try {
        const ctxCwd = (context as { cwd?: string } | undefined)?.cwd ?? process.cwd();
        const result = await getSharedResourceLockManager().withToolLocks(
          tool.name,
          params,
          ctxCwd,
          async () => normalizeHarnessToolResult(await tool.execute(toolCallId, params, executionSignal, onUpdate, context)),
          executionSignal,
        );
        if (timedOut) return harnessToolErrorResult("TOOL_TIMEOUT", `tool timed out after ${timeoutMs}ms`);
        if (executionSignal?.aborted) return harnessToolErrorResult("ABORTED", "tool call aborted");
        return result;
      } catch (error) {
        if (timedOut) return harnessToolErrorResult("TOOL_TIMEOUT", `tool timed out after ${timeoutMs}ms`);
        if (executionSignal?.aborted) return harnessToolErrorResult("ABORTED", "tool call aborted");
        return harnessToolFailureResult(error);
      } finally {
        if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
        for (const { source, listener } of abortListeners) source.removeEventListener("abort", listener);
      }
    },
  };
}
