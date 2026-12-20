/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  DefaultResourceLoader,
  SessionManager,
  createAgentSession,
  type AgentSession,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { randomUUID } from "node:crypto";
import {
  beginBrowserRunViaBridge,
  collectBrowserRunTelemetryViaBridge,
  dispatchBrowserActionViaBridge,
  finishBrowserRunViaBridge,
  validateBrowserUrlViaBridge,
} from "../../../../agentSlot/workerBridge";
import { redactText, redactUrl } from "../../../../browser/redaction";
import { validateNavigationUrl } from "../../../../browser/security";
import type { BrowserService } from "../../../../browser/service";
import { defaultAgentWorkspaceDir } from "../../mainAgent/core/hostPaths";
import { getAgentRuntimeConfig } from "../../mainAgent/core/agentRuntimeConfig";
import {
  beginEnterpriseTurn,
  finishEnterpriseTurn,
  readSessionTokenTotals,
} from "../../mainAgent/core/billingPolicy";
import { assertModelAllowedByLocalLock, resolveRoleModel } from "../../composition/modelRouting";
import { scrubSecretsFromText } from "../../tools/guard/secretScrubber";
import type { BrowserToolDispatcher } from "../../tools/browser/registry";
import { BROWSER_TOOL_SPECS } from "../../tools/browser/schemas";
import { getSubagentHostRuntime } from "../common/runtime";
import {
  combineSubagentAbortSignals,
  emitSubagentLifecycle,
  finalizeChildAgentSession,
} from "../common/session";
import { BROWSER_SUBAGENT_SYSTEM_PROMPT, buildBrowserSubagentTaskPrompt } from "./prompt";

export interface BrowserSubagentRequest {
  goal: string;
  url?: string;
  viewportPreset?: "desktop" | "laptop" | "tablet" | "mobile";
  runAudit?: boolean;
  captureFinalScreenshot?: boolean;
}

export interface BrowserSubagentStepSummary {
  tool: string;
  status: "running" | "completed" | "failed";
  summary: string;
}

export interface BrowserSubagentResult {
  ok: boolean;
  goal: string;
  tabId?: string;
  url: string;
  title: string;
  summary: string;
  reasoningExcerpt?: string;
  steps: BrowserSubagentStepSummary[];
  consoleErrors: Array<{ text: string; source?: string; line?: number }>;
  pageErrors: Array<{ message: string; url?: string; line?: number }>;
  failedRequests: Array<{ method: string; url: string; status?: number; failedReason?: string }>;
  auditSummary?: Record<string, unknown>;
  screenshotPath?: string;
  aborted?: boolean;
}

export interface BrowserSubagentDeps {
  getBrowserService?: () => BrowserService | null;
  dispatcher?: BrowserToolDispatcher;
  getHostRuntime?: typeof getSubagentHostRuntime;
  sessionFactory?: typeof createAgentSession;
}

function buildInternalBrowserTools(
  dispatcher: BrowserToolDispatcher,
  tabId: string,
  signal: AbortSignal,
): ToolDefinition[] {
  return BROWSER_TOOL_SPECS.map((spec): ToolDefinition => ({
    name: spec.name,
    label: spec.label,
    description: spec.description,
    promptSnippet: spec.description,
    executionMode: spec.executionMode,
    parameters: spec.parameters as unknown as ToolDefinition["parameters"],
    execute: async (_id: string, params: unknown) => {
      if (signal.aborted) {
        throw new Error("Browser sub-agent aborted");
      }
      const raw = (params && typeof params === "object" ? params : {}) as Record<string, unknown>;
      const withTab = raw.tabId ? raw : { ...raw, tabId };
      const result = await dispatcher(spec.name, withTab);
      if (spec.name === "browser_screenshot" && typeof result.base64Png === "string" && result.base64Png.length > 0) {
        const { base64Png, ...rest } = result;
        return {
          content: [
            { type: "text" as const, text: JSON.stringify(rest, null, 2) },
            { type: "image" as const, data: base64Png, mimeType: "image/png" },
          ],
          details: rest,
        };
      }
      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
        details: result,
      };
    },
  })) as unknown as ToolDefinition[];
}

function formatProgressSnapshot(
  goal: string,
  thinking: string,
  steps: readonly BrowserSubagentStepSummary[],
): string {
  const lines = [`Goal: ${goal}`];
  const recentThinking = thinking.trim().slice(-420);
  if (recentThinking) {
    lines.push(`Thinking: ${recentThinking}`);
  }
  if (steps.length > 0) {
    lines.push("Browser Steps:");
    for (const s of steps.slice(-8)) {
      lines.push(`- [${s.status}] ${s.tool}: ${s.summary}`);
    }
  }
  return lines.join("\n");
}

function assistantTextFromSession(session: AgentSession): string {
  const messages = (session as unknown as { state?: { messages?: unknown[] } }).state?.messages;
  if (!Array.isArray(messages)) return "";
  const last = [...messages].reverse().find(
    (m) => m && typeof m === "object" && (m as { role?: unknown }).role === "assistant",
  ) as { content?: unknown } | undefined;
  if (!last) return "";
  if (typeof last.content === "string") return last.content;
  if (!Array.isArray(last.content)) return "";
  return last.content
    .filter((p) => p && typeof p === "object" && (p as { type?: unknown }).type === "text")
    .map((p) => String((p as { text?: unknown }).text ?? ""))
    .join("");
}

export async function runBrowserSubagentTask(
  request: BrowserSubagentRequest,
  signal: AbortSignal | undefined,
  onProgress: ((text: string) => void) | undefined,
  deps: BrowserSubagentDeps = {},
): Promise<BrowserSubagentResult> {
  const goal = String(request.goal ?? "").trim();
  if (!goal) {
    throw new Error("Browser Sub-Agent requires a concrete 'goal'.");
  }

  const runtimeCfg = getAgentRuntimeConfig();
  if (runtimeCfg.browserProtection || runtimeCfg.browserAutomationMode === "off") {
    throw new Error("Browser automation is blocked by Browser Protection settings (Settings -> Browser & Network).");
  }

  const explicitService = deps.getBrowserService?.() ?? null;
  let searchEngine = explicitService?.getSettings().searchEngine ?? "duckduckgo";
  let runLock: { tabId: string; signal: AbortSignal } | null = null;
  let initialUrl: string | undefined;

  if (explicitService) {
    if (request.url?.trim()) {
      const valid = validateNavigationUrl(request.url.trim(), searchEngine);
      if (!valid.ok) throw new Error(valid.error);
      initialUrl = valid.url;
    }
    runLock = await explicitService.beginSubagentRun(`Running: ${goal.slice(0, 60)}`, initialUrl);
  } else {
    if (request.url?.trim()) {
      const valid = await validateBrowserUrlViaBridge(request.url.trim());
      if (!valid.ok) throw new Error(valid.error);
      initialUrl = valid.url;
    }
    const remoteLock = await beginBrowserRunViaBridge(`Running: ${goal.slice(0, 60)}`, initialUrl);
    searchEngine = remoteLock.searchEngine as typeof searchEngine;
    runLock = { tabId: remoteLock.tabId, signal: new AbortController().signal };
  }

  const host = (deps.getHostRuntime ?? getSubagentHostRuntime)();
  const runtime = host.state.modelRuntime;
  const model = await resolveRoleModel(runtime, "browser", host.state.model);
  if (!runtime || !model) {
    if (explicitService) {
      explicitService.finishSubagentRun(false);
    } else {
      await finishBrowserRunViaBridge(false).catch(() => {});
    }
    throw new Error("Browser Sub-Agent requires an active AI model configured in the Main Agent.");
  }

  const combined = combineSubagentAbortSignals(signal, runLock.signal);
  const dispatcher = deps.dispatcher ?? dispatchBrowserActionViaBridge;
  const cwd = host.state.cwd ?? defaultAgentWorkspaceDir();
  const parentSessionId = host.state.session?.sessionId ?? "";
  const parentThinking = (host.state.session as unknown as { thinkingLevel?: unknown } | undefined)?.thinkingLevel;
  const subagentId = `browser-sub-${randomUUID().slice(0, 8)}`;

  const steps: BrowserSubagentStepSummary[] = [];
  let thinkingBuffer = "";
  let streamedAnswer = "";
  let childSession: AgentSession | null = null;
  let ok = false;

  emitSubagentLifecycle(host.emitRendererEvent, {
    sessionId: parentSessionId,
    phase: "spawned",
    subagentId,
    subagentType: "browserAgent",
    status: "running",
  });

  try {
    if (initialUrl && initialUrl !== "about:blank") {
      await dispatcher("browser_navigate", { url: initialUrl, tabId: runLock.tabId });
    }
    if (request.viewportPreset) {
      await dispatcher("browser_set_viewport", { preset: request.viewportPreset, tabId: runLock.tabId });
    }

    const loader = new DefaultResourceLoader({
      cwd,
      agentDir: host.piHome(),
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
      systemPrompt: BROWSER_SUBAGENT_SYSTEM_PROMPT,
    });
    await loader.reload();

    const customTools = buildInternalBrowserTools(dispatcher, runLock.tabId, combined.signal);
    const factory = deps.sessionFactory ?? createAgentSession;
    const created = await factory({
      cwd,
      agentDir: host.piHome(),
      modelRuntime: runtime,
      model,
      ...(typeof parentThinking === "string" ? { thinkingLevel: parentThinking as never } : {}),
      noTools: "builtin",
      customTools,
      resourceLoader: loader,
      sessionManager: SessionManager.inMemory(cwd),
    });
    childSession = created.session;

    const emitSnapshot = () => onProgress?.(formatProgressSnapshot(goal, thinkingBuffer, steps));
    const unsubscribe = childSession.subscribe((ev: unknown) => {
      const e = ev as Record<string, any>;
      if (e.type === "message_update") {
        const ame = e.assistantMessageEvent;
        if (ame?.type === "thinking_delta" && typeof ame.delta === "string") {
          thinkingBuffer += ame.delta;
          emitSnapshot();
        } else if (ame?.type === "text_delta" && typeof ame.delta === "string") {
          streamedAnswer += ame.delta;
        }
      } else if (e.type === "tool_execution_start") {
        const tName = String(e.toolName ?? "browser_action");
        const args = (e.args ?? {}) as Record<string, unknown>;
        const summary = typeof args.url === "string"
          ? args.url
          : typeof args.selector === "string"
            ? args.selector
            : typeof args.preset === "string"
              ? args.preset
              : tName;
        steps.push({ tool: tName, status: "running", summary: String(summary).slice(0, 120) });
        emitSnapshot();
      } else if (e.type === "tool_execution_end") {
        const tName = String(e.toolName ?? "");
        const lastIdx = [...steps].reverse().findIndex((s) => s.tool === tName && s.status === "running");
        if (lastIdx >= 0) {
          steps[steps.length - 1 - lastIdx]!.status = e.isError ? "failed" : "completed";
        }
        emitSnapshot();
      }
    });

    const onAbort = () => {
      void childSession?.abort().catch(() => {});
    };
    combined.signal.addEventListener("abort", onAbort, { once: true });

    assertModelAllowedByLocalLock(model as { provider?: string; id?: string });
    const rawTaskPrompt = buildBrowserSubagentTaskPrompt({
      tabId: runLock.tabId,
      initialUrl,
      viewportPreset: request.viewportPreset,
      goal,
    });
    const taskPrompt = runtimeCfg.secretScrubberEnabled
      ? scrubSecretsFromText(rawTaskPrompt, runtimeCfg.customSecretPatterns).text
      : rawTaskPrompt;

    const beforeTokens = readSessionTokenTotals(childSession);
    const reservation = await beginEnterpriseTurn({
      traceId: subagentId,
      providerId: (model as { provider?: string }).provider,
      modelId: (model as { id?: string }).id,
      promptText: taskPrompt,
      beforeTokens,
    });
    let promptSucceeded = false;
    try {
      await childSession.prompt(taskPrompt);
      promptSucceeded = true;
    } finally {
      combined.signal.removeEventListener("abort", onAbort);
      unsubscribe();
      const afterTokens = readSessionTokenTotals(childSession);
      await finishEnterpriseTurn(reservation, {
        succeeded: promptSucceeded,
        afterTokens,
      }).catch(() => {});
    }

    const auditSummary = request.runAudit && !combined.signal.aborted
      ? await dispatcher("browser_review_audit", { tabId: runLock.tabId }).catch(() => undefined)
      : undefined;

    let screenshotPath: string | undefined;
    if (request.captureFinalScreenshot !== false && !combined.signal.aborted) {
      const shot = await dispatcher("browser_screenshot", { tabId: runLock.tabId }).catch(() => undefined);
      if (shot && typeof shot.savedPath === "string") {
        screenshotPath = shot.savedPath;
      }
    }

    const telemetry = explicitService
      ? (() => {
          const tab = explicitService.getTab(runLock.tabId);
          return {
            url: redactUrl(tab?.view.webContents.getURL() || tab?.state.url || "about:blank"),
            title: tab?.state.title || "",
            consoleErrors: explicitService.cdp
              .getConsole(runLock.tabId)
              .filter((c) => c.level === "error")
              .slice(-15)
              .map((c) => ({ text: c.text, source: c.source, line: c.line })),
            pageErrors: explicitService.cdp
              .getPageErrors(runLock.tabId)
              .slice(-15)
              .map((p) => ({ message: p.message, url: p.url, line: p.line })),
            failedRequests: explicitService.cdp
              .getNetwork(runLock.tabId)
              .filter((n) => Boolean(n.failedReason) || (typeof n.status === "number" && n.status >= 400))
              .slice(-15)
              .map((n) => ({ method: n.method, url: n.url, status: n.status, failedReason: n.failedReason })),
          };
        })()
      : await collectBrowserRunTelemetryViaBridge(runLock.tabId);

    const answer = streamedAnswer.trim() || assistantTextFromSession(childSession).trim();
    const aborted = combined.signal.aborted;
    ok = !aborted;

    return {
      ok,
      goal,
      tabId: runLock.tabId,
      url: telemetry.url,
      title: telemetry.title,
      summary: redactText(answer || (aborted ? "Browser Sub-Agent stopped by user." : "Browser task finished."), 4_000),
      ...(thinkingBuffer.trim() ? { reasoningExcerpt: redactText(thinkingBuffer.trim(), 1_200) } : {}),
      steps: steps.slice(-25),
      consoleErrors: telemetry.consoleErrors,
      pageErrors: telemetry.pageErrors,
      failedRequests: telemetry.failedRequests,
      ...(auditSummary ? { auditSummary } : {}),
      ...(screenshotPath ? { screenshotPath } : {}),
      ...(aborted ? { aborted: true } : {}),
    };
  } finally {
    combined.dispose();
    await finalizeChildAgentSession(childSession, () => {
      if (explicitService) {
        explicitService.finishSubagentRun(ok);
      } else {
        void finishBrowserRunViaBridge(ok).catch(() => {});
      }
    });
    emitSubagentLifecycle(host.emitRendererEvent, {
      sessionId: parentSessionId,
      phase: "finished",
      subagentId,
      subagentType: "browserAgent",
      status: combined.signal.aborted ? "cancelled" : ok ? "completed" : "failed",
    });
  }
}
