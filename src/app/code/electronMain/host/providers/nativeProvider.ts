/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { TurnTelemetryTracker } from "@app/agent";
import type {
  AgentInitOutcome,
  AgentPromptRequest,
  AgentPromptResult,
  AgentProviderDescriptor,
  AgentSessionSummary,
  IAgentRuntimeProvider,
  NormalizedAgentEvent,
} from "@app/platform-agent/common";
import { BUILTIN_AGENT_PROVIDER_DESCRIPTOR, type BuiltinProviderExtras } from "../../agentSlot/slotManager";
import { getAgentWorkerClient, shouldUseAgentWorkerProcess } from "../../agentSlot/workerClient";
import { agentHost, ensureAgentHostLoaded } from "../ipc/agentHostProxy";
import { getToolAccessLevel } from "../../../../../../packages/agents/tools/src/common/toolSafety";

export interface NativeAgentProvider extends IAgentRuntimeProvider, BuiltinProviderExtras {}

function extractMessageText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((p): p is { type?: unknown; text?: unknown } => Boolean(p && typeof p === "object"))
    .filter((p) => p.type === "text" && typeof p.text === "string")
    .map((p) => p.text as string)
    .join("");
}

function extractToolOutputText(result: unknown): string | undefined {
  if (!result || typeof result !== "object") return undefined;
  const content = (result as { content?: unknown }).content;
  const text = extractMessageText(content);
  return text ? text.slice(0, 4000) : undefined;
}

function deriveApprovalRisk(toolName: string): "low" | "medium" | "high" {
  const access = getToolAccessLevel(toolName);
  if (access === "destructive" || access === "exec") return "high";
  if (access === "write" || access === "network") return "medium";
  return "low";
}

/**
 * Adapts the pre-bundled canonical `agentHost` / `BrainAgentController` runtime to the
 * neutral `IAgentRuntimeProvider` contract so Electron Main and Workbench stay decoupled
 * from Pi/DeepSeek/Brain implementation details and can swap or detach cleanly.
 */
export function createNativeAgentProvider(): NativeAgentProvider {
  const descriptor: AgentProviderDescriptor = BUILTIN_AGENT_PROVIDER_DESCRIPTOR;
  const listeners = new Set<(event: NormalizedAgentEvent) => void>();
  const telemetryTracker = new TurnTelemetryTracker();
  let unbindHostEvents: (() => void) | null = null;
  let unbindPluginEvents: (() => void) | null = null;
  let disposed = false;

  const emitNormalized = (event: NormalizedAgentEvent) => {
    for (const listener of [...listeners]) {
      try {
        listener(event);
      } catch {
        // Isolate subscriber exceptions cleanly
      }
    }
  };

  const ensureHostSubscribed = () => {
    if (disposed) return;
    let hostOnEvent: unknown;
    let hostOnPluginEvent: unknown;
    try {
      hostOnEvent = (agentHost as { onEvent?: unknown }).onEvent;
      hostOnPluginEvent = (agentHost as { onPluginEvent?: unknown }).onPluginEvent;
    } catch {
      // agentHost binding may still be initializing; subscribe() or init() will retry once ready.
      return;
    }
    if (!unbindHostEvents && typeof hostOnEvent === "function") {
      unbindHostEvents = agentHost.onEvent((rawEvent) => {
        const event = rawEvent as unknown as Record<string, unknown>;
        const type = typeof event.type === "string" ? event.type : "";
        const rawSid = typeof event.sessionId === "string" && event.sessionId ? event.sessionId : undefined;
        const sessionId = rawSid ?? agentHost.getSession()?.sessionId ?? "default";
        const timestamp = typeof event.timestamp === "number" ? event.timestamp : Date.now();
        const telemetryMetrics = telemetryTracker.recordEvent(
          sessionId,
          rawEvent as Parameters<TurnTelemetryTracker["recordEvent"]>[1],
          timestamp,
        );

        if (type === "agent_start") {
          emitNormalized({ type: "status", sessionId, timestamp, status: "running" });
        } else if (type === "agent_settled" || type === "agent_end") {
          if (telemetryMetrics) {
            emitNormalized({ type: "telemetry", sessionId, timestamp, metrics: telemetryMetrics });
          }
          const stopReason =
            telemetryMetrics?.stopReason ??
            (typeof (event.message as { stopReason?: unknown } | undefined)?.stopReason === "string"
              ? ((event.message as { stopReason?: string }).stopReason ?? undefined)
              : typeof event.stopReason === "string"
                ? event.stopReason
                : undefined);
          const errorMessage =
            telemetryMetrics?.errorMessage ??
            (typeof event.errorMessage === "string" ? event.errorMessage : undefined);
          const isError = stopReason === "error" || Boolean(errorMessage);
          if (isError && errorMessage) {
            emitNormalized({ type: "error", sessionId, timestamp, message: errorMessage });
          }
          emitNormalized({
            type: "status",
            sessionId,
            timestamp,
            status: isError ? "error" : "finished",
          });
        } else if (type === "message_update") {
          const ame = event.assistantMessageEvent as Record<string, unknown> | undefined;
          const ameType = typeof ame?.type === "string" ? ame.type : "";
          const delta = typeof ame?.delta === "string" ? ame.delta : "";
          if (ameType === "text_delta" && delta) {
            emitNormalized({ type: "textDelta", sessionId, timestamp, delta });
          } else if (ameType === "thinking_delta" && delta) {
            emitNormalized({ type: "thoughtDelta", sessionId, timestamp, delta });
          } else if (ameType === "toolcall_start" || ameType === "toolcall_end") {
            const tc = ame?.toolCall as { name?: unknown; arguments?: { focus?: unknown } } | undefined;
            if (tc?.name === "setFocus" && typeof tc.arguments?.focus === "string" && tc.arguments.focus.trim()) {
              emitNormalized({
                type: "focus",
                sessionId,
                timestamp,
                focus: tc.arguments.focus.trim(),
              });
            }
          } else if (ameType === "error") {
            const ameMsg = ame?.message as { errorMessage?: unknown } | undefined;
            const errMsg =
              typeof ame?.errorMessage === "string"
                ? ame.errorMessage
                : typeof ameMsg?.errorMessage === "string"
                  ? String(ameMsg.errorMessage)
                  : "Provider stream error";
            emitNormalized({ type: "error", sessionId, timestamp, message: errMsg });
          }
        } else if (type === "message_end") {
          const msg = event.message as { role?: unknown; content?: unknown } | undefined;
          const role = msg?.role;
          if (role === "assistant" || role === "user" || role === "system") {
            emitNormalized({
              type: "messageEnd",
              sessionId,
              timestamp,
              role,
              text: extractMessageText(msg?.content),
            });
          }
        } else if (type === "tool_execution_start") {
          const toolName = String(event.toolName ?? "tool");
          const rawArgs = (event.args as Record<string, unknown> | undefined) ?? {};
          if (toolName === "setFocus" && typeof rawArgs.focus === "string" && rawArgs.focus.trim()) {
            emitNormalized({ type: "focus", sessionId, timestamp, focus: rawArgs.focus.trim() });
          } else {
            emitNormalized({
              type: "toolStart",
              sessionId,
              timestamp,
              toolCallId: String(event.toolCallId ?? ""),
              toolName,
              args: rawArgs,
            });
          }
        } else if (type === "tool_execution_end") {
          const toolName = String(event.toolName ?? "tool");
          const output = extractToolOutputText(event.result);
          emitNormalized({
            type: "toolEnd",
            sessionId,
            timestamp,
            toolCallId: String(event.toolCallId ?? ""),
            toolName,
            isError: Boolean(event.isError),
            ...(output ? { output } : {}),
          });
        } else if (type === "auto_retry_end" && event.success === false) {
          emitNormalized({
            type: "error",
            sessionId,
            timestamp,
            message: typeof event.finalError === "string" ? event.finalError : "Retry exhausted",
          });
        } else if (type === "error") {
          emitNormalized({
            type: "error",
            sessionId,
            timestamp,
            message: typeof event.message === "string" ? event.message : "Agent error",
          });
        }
      });
    }

    if (!unbindPluginEvents && typeof hostOnPluginEvent === "function") {
      unbindPluginEvents = agentHost.onPluginEvent((rawPluginEvent) => {
        const rec = rawPluginEvent as { type?: unknown; payload?: unknown; timestamp?: unknown } | undefined;
        if (rec?.type !== "session/permission") return;
        const payload = (rec.payload ?? {}) as {
          requestId?: unknown;
          sessionId?: unknown;
          toolName?: unknown;
          title?: unknown;
          message?: unknown;
        };
        const requestId = typeof payload.requestId === "string" ? payload.requestId : "";
        if (!requestId) return;
        const toolName = typeof payload.toolName === "string" ? payload.toolName : "tool";
        emitNormalized({
          type: "approvalRequested",
          sessionId:
            typeof payload.sessionId === "string" && payload.sessionId
              ? payload.sessionId
              : (agentHost.getSession()?.sessionId ?? "default"),
          timestamp: typeof rec.timestamp === "number" ? rec.timestamp : Date.now(),
          requestId,
          toolName,
          reason:
            (typeof payload.message === "string" && payload.message) ||
            (typeof payload.title === "string" && payload.title) ||
            `Permission required for ${toolName}`,
          risk: deriveApprovalRisk(toolName),
        });
      });
    }
  };

  return {
    descriptor,
    async init(options?: { cwd?: string; traceId?: string }): Promise<AgentInitOutcome> {
      disposed = false;
      try {
        await ensureAgentHostLoaded();
        await agentHost.init(options);
        ensureHostSubscribed();
        const auth = await agentHost.authStatus();
        return {
          ok: true,
          providerId: descriptor.id,
          providerName: descriptor.name,
          cwd: agentHost.getCwd(),
          authenticated: auth.authenticated,
          reason: auth.error,
        };
      } catch (err) {
        return {
          ok: false,
          providerId: descriptor.id,
          providerName: descriptor.name,
          authenticated: false,
          reason: err instanceof Error ? err.message : String(err),
        };
      }
    },
    async dispose(): Promise<void> {
      disposed = true;
      if (unbindHostEvents) {
        try {
          unbindHostEvents();
        } catch {
          // Best effort listener teardown.
        }
        unbindHostEvents = null;
      }
      if (unbindPluginEvents) {
        try {
          unbindPluginEvents();
        } catch {
          // Best effort listener teardown.
        }
        unbindPluginEvents = null;
      }
      if (shouldUseAgentWorkerProcess()) {
        const client = getAgentWorkerClient();
        if (client.isRunning()) {
          await client.dispose();
        }
        return;
      }
      await agentHost.dispose();
    },
    isBusy(): boolean {
      if (shouldUseAgentWorkerProcess()) {
        return getAgentWorkerClient().getMirror().busy;
      }
      const session = (agentHost as { getSession?: () => { isStreaming?: boolean } | null }).getSession?.();
      return Boolean(session?.isStreaming);
    },
    getCwd(): string | undefined {
      return agentHost.getCwd();
    },
    async listSessions(cwd?: string): Promise<readonly AgentSessionSummary[]> {
      const items = await agentHost.listSessions(cwd);
      return items
        .filter((item) => typeof item?.sessionId === "string")
        .map((item) => ({
          sessionId: item.sessionId,
          cwd: item.cwd ?? cwd ?? "",
          title: item.title,
          modelId: item.modelRef?.id,
          createdAt: Date.parse(item.createdAt) || undefined,
          updatedAt: Date.parse(item.updatedAt) || undefined,
        }));
    },
    async createSession(
      cwd: string,
      options?: { modelId?: string; title?: string; traceId?: string },
    ): Promise<{ ok: true; sessionId: string } | { ok: false; error: string }> {
      return agentHost.newSession(cwd, options?.modelId, { traceId: options?.traceId });
    },
    async sendPrompt(request: AgentPromptRequest): Promise<AgentPromptResult> {
      const res = await agentHost.prompt(request.prompt, {
        sessionId: request.sessionId,
        signal: request.signal,
      });
      return {
        ok: true,
        sessionId: (res as { sessionId?: string })?.sessionId ?? request.sessionId,
      };
    },
    async cancel(sessionId?: string): Promise<void> {
      if (shouldUseAgentWorkerProcess()) {
        const client = getAgentWorkerClient();
        if (!client.isRunning()) return;
        const mirror = client.getMirror();
        if (!mirror.busy && !mirror.initialized) return;
      }
      await agentHost.abort(sessionId ? { sessionId } : undefined);
    },
    subscribe(listener: (event: NormalizedAgentEvent) => void): () => void {
      listeners.add(listener);
      ensureHostSubscribed();
      if (!disposed && !unbindHostEvents) {
        void ensureAgentHostLoaded()
          .then(() => {
            if (!disposed && listeners.size > 0) {
              ensureHostSubscribed();
            }
          })
          .catch(() => undefined);
      }
      return () => {
        listeners.delete(listener);
      };
    },
    async syncWorkspaceScope(force = false): Promise<void> {
      await agentHost.syncWorkbenchScope(force);
    },
    async bindCurrentSessionToTenant(tenantId = ""): Promise<unknown> {
      return agentHost.bindCurrentSessionToTenant(tenantId);
    },
  };
}
