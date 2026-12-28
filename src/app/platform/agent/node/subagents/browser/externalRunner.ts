/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import {
  DefaultResourceLoader,
  SessionManager,
  createAgentSession,
  type AgentSession,
  type ToolDefinition,
} from "@earendil-works/pi-coding-agent";
import { getAgentHostDeps } from "../../../common/contracts/hostDeps";
import { getAgentRuntimeConfig } from "../../agent/agentRuntimeConfig";
import {
  beginEnterpriseTurn,
  finishEnterpriseTurn,
  readSessionTokenTotals,
} from "../../agent/billingPolicy";
import { assertModelAllowedByLocalLock, resolveRoleModel } from "../../providers/modelRouting";
import { scrubSecretsFromText } from "../../tools/guard/security/secretScrubber";
import { getSubagentHostRuntime } from "../common/runtime";
import {
  combineSubagentAbortSignals,
  emitSubagentLifecycle,
  finalizeChildAgentSession,
} from "../common/session";
import { EXTERNAL_BROWSER_COMMAND_SPECS } from "./externalCommandSpecs";
import { EXTERNAL_BROWSER_SYSTEM_PROMPT, buildExternalBrowserTaskPrompt } from "./externalPrompt";

export interface ExternalBrowserRequest {
  goal: string;
  url?: string;
  captureFinalScreenshot?: boolean;
}

export interface ExternalBrowserStep {
  tool: string;
  status: "running" | "completed" | "failed";
  summary: string;
}

export interface ExternalBrowserResult {
  ok: boolean;
  goal: string;
  summary: string;
  url?: string;
  title?: string;
  bridgeConnected: boolean;
  browser?: string;
  steps: ExternalBrowserStep[];
  screenshotPath?: string;
  aborted?: boolean;
}

export interface ExternalBrowserDeps {
  getHostRuntime?: typeof getSubagentHostRuntime;
  sessionFactory?: typeof createAgentSession;
}

const TARGET_LABELS: Record<string, string> = {
  default: "system default browser",
  chrome: "Google Chrome",
  edge: "Microsoft Edge",
  brave: "Brave",
  chromium: "Chromium",
  custom: "custom browser executable",
};

function buildExternalBrowserTools(signal: AbortSignal): ToolDefinition[] {
  return EXTERNAL_BROWSER_COMMAND_SPECS.map(
    (spec): ToolDefinition => ({
      name: spec.name,
      label: spec.name,
      description: spec.description,
      promptSnippet: spec.description,
      executionMode: "sequential",
      parameters: spec.parameters as unknown as ToolDefinition["parameters"],
      execute: async (_id: string, params: unknown) => {
        if (signal.aborted) throw new Error("External browser sub-agent aborted");
        const raw = (params && typeof params === "object" ? params : {}) as Record<string, unknown>;
        const dispatch = getAgentHostDeps().browser?.dispatchAction;
        if (!dispatch) throw new Error("External browser bridge is unavailable");
        const result = await dispatch(spec.action, raw);
        if (spec.action === "screenshot" && typeof result.base64Png === "string" && result.base64Png.length > 0) {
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
    }),
  ) as unknown as ToolDefinition[];
}

function assistantText(session: AgentSession): string {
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

async function readBridgeStatus(): Promise<{ connected: boolean; browserTarget: string; browserExecutable?: string }> {
  try {
    const dispatch = getAgentHostDeps().browser?.dispatchAction;
    if (!dispatch) return { connected: false, browserTarget: "default" };
    const status = await dispatch("status", {});
    return {
      connected: Boolean(status.connected),
      browserTarget: String(status.browserTarget ?? "default"),
      ...(typeof status.browserExecutable === "string" ? { browserExecutable: status.browserExecutable } : {}),
    };
  } catch {
    return { connected: false, browserTarget: "default" };
  }
}

async function readActiveTab(): Promise<{ url?: string; title?: string }> {
  try {
    const dispatch = getAgentHostDeps().browser?.dispatchAction;
    if (!dispatch) return {};
    const listed = await dispatch("tabs_list", {});
    const tabs = Array.isArray(listed.tabs) ? (listed.tabs as Array<Record<string, unknown>>) : [];
    const active = tabs.find((t) => t.active === true) ?? tabs[0];
    if (!active) return {};
    return {
      ...(typeof active.url === "string" ? { url: active.url } : {}),
      ...(typeof active.title === "string" ? { title: active.title } : {}),
    };
  } catch {
    return {};
  }
}

export async function runExternalBrowserTask(
  request: ExternalBrowserRequest,
  signal: AbortSignal | undefined,
  onProgress: ((text: string) => void) | undefined,
  deps: ExternalBrowserDeps = {},
): Promise<ExternalBrowserResult> {
  const goal = String(request.goal ?? "").trim();
  if (!goal) throw new Error("externalBrowser requires a concrete 'goal'.");
  const runtimeCfg = getAgentRuntimeConfig();
  if (runtimeCfg.browserProtection || runtimeCfg.browserAutomationMode === "off") {
    throw new Error("Browser automation is blocked by Browser Protection settings (Settings -> Browser & Network).");
  }

  const host = (deps.getHostRuntime ?? getSubagentHostRuntime)();
  const runtime = host.state.modelRuntime;
  const model = await resolveRoleModel(runtime, "browser", host.state.model);
  if (!runtime || !model) {
    throw new Error("externalBrowser requires an active AI model configured in the Main Agent.");
  }

  const combined = combineSubagentAbortSignals(signal, undefined);
  const cwd = host.state.cwd ?? host.ninsorAgentHome();
  const parentSessionId = host.state.session?.sessionId ?? "";
  const parentThinking = (host.state.session as unknown as { thinkingLevel?: unknown } | undefined)?.thinkingLevel;
  const subagentId = `external-browser-sub-${randomUUID().slice(0, 8)}`;
  const steps: ExternalBrowserStep[] = [];
  let thinkingBuffer = "";
  let streamedAnswer = "";
  let childSession: AgentSession | null = null;
  let ok = false;
  let bridgeConnected = false;
  let browserLabel = TARGET_LABELS.default!;

  emitSubagentLifecycle(host.emitRendererEvent, {
    sessionId: parentSessionId,
    phase: "spawned",
    subagentId,
    subagentType: "externalBrowser",
    status: "running",
  });

  try {
    let status = await readBridgeStatus();
    browserLabel = status.browserExecutable ? `${TARGET_LABELS[status.browserTarget] ?? status.browserTarget} (${status.browserExecutable})` : (TARGET_LABELS[status.browserTarget] ?? status.browserTarget);
    if (request.url?.trim()) {
      const dispatch = getAgentHostDeps().browser?.dispatchAction;
      if (dispatch) await dispatch("open", { url: request.url.trim() });
      // Give the extension a moment to connect when the browser was just started.
      for (let i = 0; i < 10 && !status.connected; i += 1) {
        await new Promise((resolveTimer) => setTimeout(resolveTimer, 400));
        status = await readBridgeStatus();
      }
    }
    bridgeConnected = status.connected;

    const loader = new DefaultResourceLoader({
      cwd,
      agentDir: host.ninsorAgentHome(),
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
      systemPrompt: EXTERNAL_BROWSER_SYSTEM_PROMPT,
    });
    await loader.reload();

    const factory = deps.sessionFactory ?? createAgentSession;
    const created = await factory({
      cwd,
      agentDir: host.ninsorAgentHome(),
      modelRuntime: runtime,
      model,
      ...(typeof parentThinking === "string" ? { thinkingLevel: parentThinking as never } : {}),
      noTools: "builtin",
      customTools: buildExternalBrowserTools(combined.signal),
      resourceLoader: loader,
      sessionManager: SessionManager.inMemory(cwd),
    });
    childSession = created.session;

    const emitSnapshot = () => {
      if (!onProgress) return;
      const lines = [`Goal: ${goal}`];
      const recent = thinkingBuffer.trim().slice(-380);
      if (recent) lines.push(`Thinking: ${recent}`);
      if (steps.length > 0) {
        lines.push("External Browser Steps:");
        for (const step of steps.slice(-8)) lines.push(`- [${step.status}] ${step.tool}: ${step.summary}`);
      }
      onProgress(lines.join("\n"));
    };
    const unsubscribe = childSession.subscribe((ev: unknown) => {
      const event = ev as Record<string, any>;
      if (event.type === "message_update") {
        const delta = event.assistantMessageEvent;
        if (delta?.type === "thinking_delta" && typeof delta.delta === "string") {
          thinkingBuffer += delta.delta;
          emitSnapshot();
        } else if (delta?.type === "text_delta" && typeof delta.delta === "string") {
          streamedAnswer += delta.delta;
        }
      } else if (event.type === "tool_execution_start") {
        const toolName = String(event.toolName ?? "browser_action");
        const args = (event.args ?? {}) as Record<string, unknown>;
        const summary = String(args.url ?? args.ref ?? args.selector ?? args.key ?? toolName).slice(0, 120);
        steps.push({ tool: toolName, status: "running", summary });
        emitSnapshot();
      } else if (event.type === "tool_execution_end") {
        const toolName = String(event.toolName ?? "");
        const idx = [...steps].reverse().findIndex((s) => s.tool === toolName && s.status === "running");
        if (idx >= 0) steps[steps.length - 1 - idx]!.status = event.isError ? "failed" : "completed";
        emitSnapshot();
      }
    });
    const onAbort = () => {
      void childSession?.abort().catch(() => undefined);
    };
    combined.signal.addEventListener("abort", onAbort, { once: true });

    assertModelAllowedByLocalLock(model as { provider?: string; id?: string });
    const rawTaskPrompt = buildExternalBrowserTaskPrompt({
      goal,
      url: request.url,
      browserConnected: bridgeConnected,
      browserLabel,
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
      await finishEnterpriseTurn(reservation, { succeeded: promptSucceeded, afterTokens }).catch(() => undefined);
    }

    let screenshotPath: string | undefined;
    if (request.captureFinalScreenshot !== false && !combined.signal.aborted && (await readBridgeStatus()).connected) {
      try {
        const dispatch = getAgentHostDeps().browser?.dispatchAction;
        const shot = dispatch ? await dispatch("screenshot", {}) : undefined;
        if (shot && typeof shot.savedPath === "string") screenshotPath = shot.savedPath;
      } catch {
        // final screenshot is optional
      }
    }
    const finalTab = await readActiveTab();
    const answer = streamedAnswer.trim() || assistantText(childSession).trim();
    const aborted = combined.signal.aborted;
    ok = !aborted;
    return {
      ok,
      goal,
      summary: (answer || (aborted ? "External browser task stopped by user." : "External browser task finished.")).slice(0, 5_000),
      ...(finalTab.url ? { url: finalTab.url } : {}),
      ...(finalTab.title ? { title: finalTab.title } : {}),
      bridgeConnected: (await readBridgeStatus()).connected,
      browser: browserLabel,
      steps: steps.slice(-30),
      ...(screenshotPath ? { screenshotPath } : {}),
      ...(aborted ? { aborted: true } : {}),
    };
  } finally {
    combined.dispose();
    await finalizeChildAgentSession(childSession);
    emitSubagentLifecycle(host.emitRendererEvent, {
      sessionId: parentSessionId,
      phase: "finished",
      subagentId,
      subagentType: "externalBrowser",
      status: combined.signal.aborted ? "cancelled" : ok ? "completed" : "failed",
    });
  }
}
