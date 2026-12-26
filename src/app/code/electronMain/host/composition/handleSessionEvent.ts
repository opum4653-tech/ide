/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { startProgress, finishProgress } from "../workspace/progressRuns";
import { syncSessionTasksFromTool } from "../../../../platform/agent/node/host/core/taskService";
import { extractThinkingBlock } from "../context/thinkingState";
import { InlineThinkStreamSplitter, stripInlineThinkBlocks } from "../context/inlineThinkSplitter";
import { recordAgentActivity } from "../../runtime/stallWatchdog";
import { recordDiagnostic } from "../../diagnostics/flightRecorder";
import { clampStreamingToolOutput } from "../../session/streamingOutput";
import { beginTraceSpan, resolveTraceContext, type BrainTraceSpanHandle } from "../../../../platform/agent/node/brain/observability/trace";
import { recordSessionUsageSample } from "../../../../platform/agent/node/brain/observability/sessionMetrics";
import { recordSessionTurnTelemetry } from "../../../../platform/agent/node/brain/observability/turnTelemetry";
import type { AgentSession, AgentSessionEvent } from "@earendil-works/pi-coding-agent";
import { isTransientProviderErrorMessage } from "../providers/failoverPolicy";
import { getAgentRuntimeConfig } from "../../../../platform/agent/node/host/core/agentRuntimeConfig";
import {
  consumeMessageEndText,
  recordAgentEndOutcome,
  recordTextEndContent,
  resetTurnSettleState,
  resolveSettledCompletion,
} from "./pendingContinuation";
import { clearActiveRetryStatus, clearTurnErrorEmitted, emitRetryStatusStart, markTurnErrorEmitted } from "./retryStatus";
import { recordModelStreamActivity } from "./streamWatchdog";
import { captureGeneratedMedia } from "../../session/mediaLibrary";

const pendingFileSnapshots = new Map<string, Promise<void>>();
const inlineThinkSplitters = new Map<string, InlineThinkStreamSplitter>();

function getInlineThinkSplitter(sessionId: string): InlineThinkStreamSplitter {
  let splitter = inlineThinkSplitters.get(sessionId);
  if (!splitter) {
    splitter = new InlineThinkStreamSplitter();
    inlineThinkSplitters.set(sessionId, splitter);
  }
  return splitter;
}
const activeToolSpans = new Map<string, BrainTraceSpanHandle>();

/** Keep span-name cardinality bounded and free of control characters (tool names are not secrets). */
function sanitizeToolSpanName(toolName: string): string {
  return toolName.replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 48) || "unknown";
}

function flushDeltaBatch(_sessionId: string): void {
  // Stream framing happens once at the MessagePort transport boundary (ninsorAgentStreamTransport).
}

function enqueueDeltaBatch(
  sessionId: string,
  kind: "text_delta" | "thinking_delta",
  text: string,
  blockId: string | undefined,
  emitRendererEvent: (channel: string, payload: unknown) => void,
): void {
  if (!text) return;
  const eventType = kind === "thinking_delta" ? "agent_thought_chunk" : "agent_message_chunk";
  emitRendererEvent("pi://update", {
    sessionId,
    type: eventType,
    content: [{ type: kind, text, ...(blockId ? { id: blockId } : {}) }],
  });
}

export interface HandleSessionEventDeps {
   
  state: {
    queueMirror: unknown;
    eventHandlers: Set<(event: AgentSessionEvent) => void>;
    jobsRegistry: Map<string, {
      id: string;
      kind?: string;
      label?: string;
      status?: string;
      sessionId?: string;
      startedAt?: number;
      finishedAt?: number;
      controller?: AbortController;
    }>;
    runningTasks: Map<string, {
      id: string;
      kind: string;
      description: string;
      status: string;
      sessionId?: string;
      startedAt: number;
      abortController: AbortController;
    }>;
  };
   
  context: { emit: (channel: string, payload: unknown) => void };
   
  publicQueueItems: (session: AgentSession | null) => readonly unknown[];
   
  captureFileSnapshot: (sessionId: string, toolCallId: string, toolName: string, args: unknown) => Promise<void>;
   
  emitPluginEvent: (channel: string, payload: unknown) => { sequence: number; sessionSequence: number; eventVersion: number; timestamp: number };
   
  emitRendererEvent: (channel: string, payload: unknown) => void;
   
  emitNinsorSessionEvent: (
    context: HandleSessionEventDeps["context"],
    session: AgentSession,
    event: unknown,
    payload: unknown,
    errorHandler: (eventName: string, error: unknown) => void,
  ) => void;
   
  eventNamespace: (rawType: string) => string;
   
  canonicalEventNamespace: (rawType: string) => string | null;
}

interface NinsorAgentSessionEventLike {
  type?: string;
  message?: unknown;
  toolCallId?: string;
  toolName?: string;
  args?: unknown;
  isError?: boolean;
  name?: string;
  finalError?: unknown;
  success?: unknown;

  assistantMessageEvent?: {
    type?: string;
    contentIndex?: number;
     
    id?: string;
    delta?: string;
    content?: string;
     
    deferred?: boolean;
     
    reason?: string;
     
    errorMessage?: string;
     
    partial?: unknown;
     
    message?: {
      usage?: { promptTokens?: number; completionTokens?: number; totalTokens?: number };
      stopReason?: string;
      errorMessage?: string;
    };
    toolCall?: {
      type?: string;
      id?: string;
      name?: string;
      arguments?: Record<string, unknown>;
      thoughtSignature?: string;
      namespace?: string;
    };
  };
  [key: string]: unknown;
}

export function handleSessionEvent(
  deps: HandleSessionEventDeps,
  activeSession: AgentSession,
  event: NinsorAgentSessionEventLike,
): void {
  const {
    state, context, publicQueueItems, captureFileSnapshot,
    emitPluginEvent, emitRendererEvent, emitNinsorSessionEvent,
    eventNamespace, canonicalEventNamespace,
  } = deps;

  const session = activeSession;
  const sessionEvent = { ...event, sessionId: session.sessionId };
  const rawType = event.type ?? "unknown";
  const settledTelemetry = recordSessionTurnTelemetry(session.sessionId, event as Parameters<typeof recordSessionTurnTelemetry>[1]);
  recordModelStreamActivity(session.sessionId, rawType, event.toolCallId);
  const subType = event.type === "message_update" ? `:${event.assistantMessageEvent?.type ?? "delta"}` : "";
  recordAgentActivity({
    sessionId: session.sessionId,
    eventType: `${rawType}${subType}`,
    ...(event.type === "tool_execution_start" ? { activeTool: event.toolName ?? event.toolCallId ?? "tool" } : {}),
    ...(event.type === "tool_execution_end" || event.type === "agent_end" || event.type === "agent_settled"
      ? { activeTool: null }
      : {}),
  });

  if (event.type === "message_end") {
    const m = (event.message as { role?: string; api?: string; provider?: string; model?: string; stopReason?: string; errorMessage?: string; durationMs?: number; usage?: { totalTokens?: number }; content?: unknown } | undefined);
    const contentSummary = Array.isArray(m?.content)
      ? m!.content!.map((c: { type?: string }) => c?.type ?? "?").join(",")
      : "none";
    console.log("[app] pi message_end", {
      sessionId: session.sessionId,
      role: m?.role,
      api: m?.api,
      provider: m?.provider,
      model: m?.model,
      stopReason: m?.stopReason,
      errorMessage: m?.errorMessage,
      usageTokens: m?.usage?.totalTokens,
      contentTypes: contentSummary,
    });
    if (m?.role === "assistant") {
      captureGeneratedMedia(m.content, session.sessionId);
      flushDeltaBatch(session.sessionId);
      const rawCombinedText = Array.isArray(m.content)
        ? m.content
            .filter((part): part is { type: string; text?: string } => Boolean(part && typeof part === "object" && (part as { type?: unknown }).type === "text" && typeof (part as { text?: unknown }).text === "string"))
            .map((part) => part.text ?? "")
            .join("")
        : "";
      const combinedText = consumeMessageEndText(session, stripInlineThinkBlocks(rawCombinedText), m.durationMs);
      inlineThinkSplitters.get(session.sessionId)?.reset();
      emitRendererEvent("pi://update", {
        sessionId: session.sessionId,
        type: "agent_message_chunk",
        content: [{ type: "message_end", ...(combinedText ? { content: combinedText } : {}) }],
        ...(m.stopReason ? { stopReason: m.stopReason } : {}),
        ...(m.errorMessage ? { errorMessage: m.errorMessage } : {}),
      });
    }
  } else if (event.type === "turn_end") {
    const m = (event.message as { stopReason?: string; errorMessage?: string; usage?: { totalTokens?: number } } | undefined);
    console.log("[app] pi turn_end", {
      sessionId: session.sessionId,
      stopReason: m?.stopReason,
      errorMessage: m?.errorMessage,
      usageTokens: m?.usage?.totalTokens,
    });
    emitRendererEvent("pi://update", {
      sessionId: session.sessionId,
      type: "turn_end",
      ...(m?.stopReason ? { stopReason: m.stopReason } : {}),
      ...(m?.errorMessage ? { errorMessage: m.errorMessage } : {}),
      ...(typeof m?.usage?.totalTokens === "number" ? { totalTokens: m.usage.totalTokens } : {}),
    });
  } else if (event.type === "auto_retry_start") {
    flushDeltaBatch(session.sessionId);
    const ev = event as NinsorAgentSessionEventLike & {
      attempt?: number;
      maxAttempts?: number;
      delayMs?: number;
      errorMessage?: string;
    };
    emitRetryStatusStart(session.sessionId, emitRendererEvent, {
      attempt: ev.attempt,
      maxAttempts: ev.maxAttempts,
      delayMs: ev.delayMs,
      reason: ev.errorMessage,
    });
  } else if (event.type === "turn_start" || event.type === "message_start" || event.type === "auto_retry_end") {
    clearActiveRetryStatus(session.sessionId, emitRendererEvent);
    if (event.type === "turn_start" || event.type === "message_start") {
      clearTurnErrorEmitted(session.sessionId);
    }
  }

  if (event.type === "queue_update") {
    const items = publicQueueItems(session);
    if (state.queueMirror) {
      state.queueMirror = items.map((value) => {
        const item = value as { mode: "queue" | "steer"; content: Array<{ type: "text"; text: string } | { type: "image"; mediaType: string; data?: string; name?: string }> };
        return {
          mode: item.mode,
          content: item.content.map((part) =>
            part.type === "text"
              ? { type: "text" as const, text: part.text }
              : { type: "image" as const, mediaType: part.mediaType, data: part.data ?? "", ...(part.name ? { name: part.name } : {}) },
          ),
        };
      });
    }
    emitPluginEvent("session/queue", { sessionId: session.sessionId, items });
  }

  if (event.type === "tool_execution_start") {
    const toolCallId = event.toolCallId ?? "";
    const toolName = event.toolName ?? "";
    if (toolCallId) {
      activeToolSpans.get(toolCallId)?.end();
      activeToolSpans.set(
        toolCallId,
        beginTraceSpan(`brain.tool.${sanitizeToolSpanName(toolName)}`, resolveTraceContext(session.sessionId)),
      );
    }
    const abortController = new AbortController();
    startProgress(toolCallId, session.sessionId, abortController);

    state.runningTasks.set(toolCallId, {
      id: toolCallId,
      kind: toolName,
      description: toolName,
      status: "running",
      sessionId: session.sessionId,
      startedAt: Date.now(),
      abortController,
    });
    state.jobsRegistry.set(toolCallId, {
      id: toolCallId,
      kind: toolName,
      label: toolName,
      status: "running",
      sessionId: session.sessionId,
      startedAt: Date.now(),
      controller: abortController,
    });
    emitPluginEvent("session/jobs", { sessionId: session.sessionId });
    const snapshotPromise = captureFileSnapshot(session.sessionId, toolCallId, toolName, event.args)
      .catch((error) => {
        console.warn("[app] failed to capture rewind snapshot:", error);
      })
      .finally(() => {
        if (pendingFileSnapshots.get(toolCallId) === snapshotPromise) {
          pendingFileSnapshots.delete(toolCallId);
        }
      });
    if (toolCallId) {
      pendingFileSnapshots.set(toolCallId, snapshotPromise);
    }

    const subagentTypeHint = (event.args as { subagentType?: unknown } | undefined)?.subagentType;
    const looksLikeSubagent =
      typeof subagentTypeHint === "string" ||
      /subagent|team[_-]member|agent[_-]runner/i.test(String(toolName));
    if (looksLikeSubagent) {
      emitRendererEvent("pi://subagent", {
        sessionId: session.sessionId,
        phase: "spawned",
        subagentId: toolCallId,
        subagentType: typeof subagentTypeHint === "string" ? subagentTypeHint : String(toolName),
        status: "running",
      });
    }
  } else if (event.type === "tool_execution_update") {
    const toolCallId = event.toolCallId ?? "";
    const partialResult =
      (event as { partialResult?: unknown; delta?: unknown; output?: unknown }).partialResult ??
      (event as { delta?: unknown }).delta ??
      (event as { output?: unknown }).output;
    if (toolCallId && partialResult !== undefined) {
      emitRendererEvent("pi://update", {
        sessionId: session.sessionId,
        type: "tool_call_update",
        toolCallId,
        update: { partial: true, partialResult: clampStreamingToolOutput(partialResult) },
      });
    }
  } else if (event.type === "tool_execution_end") {
    const toolCallId = event.toolCallId ?? "";
    const toolSpan = toolCallId ? activeToolSpans.get(toolCallId) : undefined;
    if (toolSpan && toolCallId) {
      activeToolSpans.delete(toolCallId);
      toolSpan.end({ isError: Boolean(event.isError) });
    }
    const job = state.jobsRegistry.get(toolCallId);
    finishProgress(toolCallId, event.isError ? "failed" : "completed", event.isError ? String(event.message ?? "tool execution failed") : undefined);

    if (job) {
      job.status = event.isError ? "failed" : "completed";
      job.finishedAt = Date.now();
    }
    if (event.isError) {
      recordDiagnostic({
        level: "warn",
        category: "tool",
        message: `Tool '${String(job?.kind ?? "unknown")}' failed: ${String(event.message ?? "tool execution failed")}`,
        sessionId: session.sessionId,
        activeTool: String(job?.kind ?? ""),
        durationMs: job?.startedAt ? Date.now() - job.startedAt : undefined,
      });
    }
    state.runningTasks.delete(toolCallId);
    emitPluginEvent("session/jobs", { sessionId: session.sessionId });
    const pendingSnap = toolCallId ? pendingFileSnapshots.get(toolCallId) : undefined;
    if (pendingSnap) {
      void pendingSnap.finally(() => {
        emitPluginEvent("session/artifacts-changed", { sessionId: session.sessionId, toolCallId });
      });
    }
    if (!event.isError) {
      captureGeneratedMedia((event as { result?: unknown }).result, session.sessionId);
      const endedToolName = String(event.toolName ?? job?.kind ?? "");
      const details = (event as { result?: { details?: Record<string, unknown> } }).result?.details;
      if (endedToolName === "taskManage") {
        const taskList = Array.isArray(details?.tasks)
          ? (details.tasks as Array<{ id?: unknown; title?: unknown; content?: unknown; status?: unknown; blockedBy?: unknown }>)
          : null;
        if (taskList) {
          void syncSessionTasksFromTool(session.sessionId, taskList)
            .catch(() => undefined)
            .finally(() => {
              emitRendererEvent("pi://task-update", { sessionId: session.sessionId, source: endedToolName });
            });
        } else {
          emitRendererEvent("pi://task-update", { sessionId: session.sessionId, source: endedToolName });
        }
      } else if (endedToolName === "artWrite" || endedToolName === "write" || endedToolName === "edit" || endedToolName === "multiEdit" || endedToolName === "apply_patch") {
        emitPluginEvent("session/artifacts-changed", { sessionId: session.sessionId, toolCallId });
      } else if (endedToolName === "planSet") {
        emitRendererEvent("pi://task-update", { sessionId: session.sessionId, source: "planSet" });
        const md = typeof details?.markdown === "string" ? details.markdown : "";
        if (md) {
          const entries = md
            .split(/\r?\n/)
            .map((line) => /^\s*(?:[-*]\s+\[([ xX])\]\s+|(?:\d+\.|#{2,3})\s+)(.+)$/.exec(line))
            .filter((m): m is RegExpExecArray => Boolean(m && m[2]?.trim()))
            .slice(0, 40)
            .map((m) => ({
              content: m[2].trim(),
              status: m[1] && m[1].toLowerCase() === "x" ? ("completed" as const) : ("pending" as const),
              priority: "medium" as const,
            }));
          if (entries.length > 0) {
            emitRendererEvent("pi://update", { sessionId: session.sessionId, type: "plan", plan: { entries } });
            // Keep the Tasks panel on the same plan entries (one task source for UI).
            void syncSessionTasksFromTool(session.sessionId, entries).catch(() => undefined);
          }
          const headingMatch = /^\s*#\s+(.+)$/m.exec(md);
          const title = headingMatch?.[1]?.trim() || "Implementation Plan";
          const fileMatches = Array.from(
            new Set(
              Array.from(md.matchAll(/`([a-zA-Z0-9_./\\-]+\.[a-zA-Z0-9]{1,8})`/g))
                .map((m) => m[1])
                .filter((p) => p.includes("/") || p.includes("\\")),
            ),
          ).slice(0, 16);
          const planFilePath =
            typeof details?.planFile === "string"
              ? details.planFile
              : typeof details?.planPath === "string"
                ? details.planPath
                : typeof details?.filePath === "string"
                  ? details.filePath
                  : undefined;
          emitRendererEvent("pi://update", {
            sessionId: session.sessionId,
            type: "plan_proposal",
            proposal: {
              planId: toolCallId || `plan-${Date.now()}`,
              sessionId: session.sessionId,
              title,
              markdown: md,
              ...(planFilePath ? { planFilePath } : {}),
              affectedFiles: fileMatches,
              steps: entries.map((e) => ({ content: e.content, status: e.status })),
              status: "awaiting_approval",
              updatedAt: Date.now(),
            },
          });
        }
      } else if (endedToolName === "submitPlan") {
        emitRendererEvent("pi://task-update", { sessionId: session.sessionId, source: "submitPlan" });
      }
      if (endedToolName === "artWrite" && details && typeof details.path === "string") {
        const artifactName = typeof details.name === "string" ? details.name : "artifact.md";
        emitRendererEvent("pi://update", {
          sessionId: session.sessionId,
          type: "brain_artifact",
          artifact: {
            name: artifactName,
            path: details.path,
            sessionId: session.sessionId,
          },
        });
      }
    }
    if (job && /subagent|team[_-]member|agent[_-]runner/i.test(String(job.kind ?? ""))) {
      emitRendererEvent("pi://subagent", {
        sessionId: session.sessionId,
        phase: "finished",
        subagentId: toolCallId,
        status: event.isError ? "failed" : "completed",
      });
    }
  }

  if (event.type === "message_update") {
    const ame = event.assistantMessageEvent;
    const ameType = ame?.type;
    const blockId = typeof ame?.id === "string" ? ame.id : undefined;

    if (ameType === "text_delta" && typeof ame?.delta === "string") {
      const segments = getInlineThinkSplitter(session.sessionId).push(ame.delta);
      for (const seg of segments) {
        enqueueDeltaBatch(session.sessionId, seg.kind, seg.text, blockId, emitRendererEvent);
      }
    } else if (ameType === "text_start") {
      inlineThinkSplitters.get(session.sessionId)?.reset();
      flushDeltaBatch(session.sessionId);
      emitRendererEvent("pi://update", {
        sessionId: session.sessionId,
        type: "agent_message_chunk",
        content: [{ type: "text_start", ...(blockId ? { id: blockId } : {}), contentIndex: ame?.contentIndex ?? 0 }],
      });
    } else if (ameType === "text_end" && typeof ame?.content === "string") {
      const leftover = inlineThinkSplitters.get(session.sessionId)?.flush() ?? [];
      for (const seg of leftover) {
        enqueueDeltaBatch(session.sessionId, seg.kind, seg.text, blockId, emitRendererEvent);
      }
      flushDeltaBatch(session.sessionId);
      const cleanEndContent = stripInlineThinkBlocks(ame.content);
      recordTextEndContent(session, cleanEndContent);
      emitRendererEvent("pi://update", {
        sessionId: session.sessionId,
        type: "agent_message_chunk",
        content: [{ type: "text_end", content: cleanEndContent, ...(blockId ? { id: blockId } : {}), contentIndex: ame?.contentIndex ?? 0 }],
      });
    } else if (ameType === "thinking_delta" && typeof ame?.delta === "string") {
      enqueueDeltaBatch(session.sessionId, "thinking_delta", ame.delta, blockId, emitRendererEvent);
    } else if (ameType === "thinking_start") {
      flushDeltaBatch(session.sessionId);
      emitRendererEvent("pi://update", {
        sessionId: session.sessionId,
        type: "agent_thought_chunk",
        content: [{ type: "thinking_start", ...(blockId ? { id: blockId } : {}), contentIndex: ame?.contentIndex ?? 0 }],
      });
    } else if (ameType === "thinking_end" && typeof ame?.content === "string") {
      flushDeltaBatch(session.sessionId);
      const ameExtra = ame as Record<string, unknown>;
      const normalizedThinking = extractThinkingBlock({
        thinking: ame.content,
        ...(typeof ameExtra.signature === "string" ? { signature: ameExtra.signature } : {}),
        ...(typeof ameExtra.reasoning_opaque === "string" ? { reasoning_opaque: ameExtra.reasoning_opaque } : {}),
      });
      emitRendererEvent("pi://update", {
        sessionId: session.sessionId,
        type: "agent_thought_chunk",
        content: [{
          type: "thinking_end",
          content: ame.content,
          ...(blockId ? { id: blockId } : {}),
          contentIndex: ame?.contentIndex ?? 0,
          deferred: ame?.deferred === true,
          ...(normalizedThinking?.id ? { signature: normalizedThinking.id } : {}),
          ...(normalizedThinking?.encrypted ? { encrypted: normalizedThinking.encrypted } : {}),
        }],
      });
    } else if (ameType === "toolcall_start" && ame?.toolCall && typeof ame.toolCall === "object") {
      flushDeltaBatch(session.sessionId);

      const tc = ame.toolCall;
      if (typeof tc.id === "string" && tc.id.length > 0) {
        const toolName = typeof tc.name === "string" ? tc.name : "tool";
        if (toolName === "setFocus") {
          const rawFocus = (tc.arguments as { focus?: unknown } | undefined)?.focus;
          if (typeof rawFocus === "string" && rawFocus.trim()) {
            emitRendererEvent("pi://update", {
              sessionId: session.sessionId,
              type: "focus_update",
              focus: rawFocus.trim(),
            });
          }
        } else {
          emitRendererEvent("pi://update", {
            sessionId: session.sessionId,
            type: "tool_call",
            toolCallId: tc.id,
            title: toolName,
            kind: toolName,
            status: "in_progress",
            content: [],
            rawInput: tc.arguments ?? {},
            ...(typeof tc.thoughtSignature === "string" ? { thoughtSignature: tc.thoughtSignature } : {}),
          });
        }
      }
    } else if (ameType === "toolcall_delta" && ame?.toolCall && typeof ame.toolCall === "object") {

      const tc = ame.toolCall;
      if (typeof tc.id === "string" && tc.id.length > 0) {
        emitRendererEvent("pi://update", {
          sessionId: session.sessionId,
          type: "tool_call_update",
          toolCallId: tc.id,
          update: { partial: true, partialResult: tc.arguments ?? {} },
        });
      }
    } else if (ameType === "toolcall_end" && ame?.toolCall && typeof ame.toolCall === "object") {

      const tc = ame.toolCall;
      if (typeof tc.id === "string" && tc.id.length > 0) {
        if (tc.name === "setFocus") {
          const rawFocus = (tc.arguments as { focus?: unknown } | undefined)?.focus;
          if (typeof rawFocus === "string" && rawFocus.trim()) {
            emitRendererEvent("pi://update", {
              sessionId: session.sessionId,
              type: "focus_update",
              focus: rawFocus.trim(),
            });
          }
        } else {
          emitRendererEvent("pi://update", {
            sessionId: session.sessionId,
            type: "tool_call_update",
            toolCallId: tc.id,
            update: {
              ...(tc.arguments !== undefined ? { rawInput: tc.arguments } : {}),
            },
          });
        }
      }
    } else if (ameType === "done") {

      const usage = (ame?.message?.usage ?? undefined) as
        | {
            promptTokens?: number;
            completionTokens?: number;
            totalTokens?: number;
            cacheRead?: number;
            cacheWrite?: number;
            cost?: { total?: number };
          }
        | undefined;
      if (usage && (typeof usage.promptTokens === "number" || typeof usage.completionTokens === "number")) {
        recordSessionUsageSample({
          sessionId: session.sessionId,
          category: "main",
          ...(typeof usage.promptTokens === "number" ? { promptTokens: usage.promptTokens } : {}),
          ...(typeof usage.completionTokens === "number" ? { completionTokens: usage.completionTokens } : {}),
          ...(typeof usage.cacheRead === "number" ? { cacheReadTokens: usage.cacheRead } : {}),
          ...(typeof usage.cacheWrite === "number" ? { cacheWriteTokens: usage.cacheWrite } : {}),
          ...(typeof usage.cost?.total === "number" ? { costUsd: usage.cost.total } : {}),
        });
      }
      emitRendererEvent("pi://update", {
        sessionId: session.sessionId,
        type: "usage_update",
        usage: {
          ...(typeof usage?.promptTokens === "number" ? { promptTokens: usage.promptTokens } : {}),
          ...(typeof usage?.completionTokens === "number" ? { completionTokens: usage.completionTokens } : {}),
          ...(typeof usage?.totalTokens === "number" ? { totalTokens: usage.totalTokens } : {}),
        },
        reason: typeof ame?.reason === "string" ? ame.reason : "stop",
      });
    } else if (ameType === "error") {
      flushDeltaBatch(session.sessionId);

      const errMsg = typeof ame?.errorMessage === "string"
        ? ame.errorMessage
        : (typeof ame?.message?.errorMessage === "string" ? ame.message.errorMessage : "provider error");
      // Defer UI termination for retryable stream errors until auto_retry_end / agent_settled
      // when auto-retry is enabled, so transient failures recover without killing the stream.
      const shouldDeferForRetry =
        getAgentRuntimeConfig().autoRetryOnFailure && isTransientProviderErrorMessage(errMsg);
      if (!shouldDeferForRetry) {
        clearActiveRetryStatus(session.sessionId, emitRendererEvent);
        emitRendererEvent("pi://update", {
          sessionId: session.sessionId,
          type: "usage_update",
          usage: {},
          errorMessage: errMsg,
          reason: typeof ame?.reason === "string" ? ame.reason : "error",
        });
        emitPluginEvent("turn/error", {
          sessionId: session.sessionId,
          kind: "error",
          detail: errMsg,
        });
      }
    }
     
  }

  if (
    event.type === "agent_start" ||
    event.type === "turn_start" ||
    event.type === "message_start" ||
    event.type === "auto_retry_start"
  ) {
    resetTurnSettleState(session, event.type === "agent_start" || event.type === "auto_retry_start");
  }
  if (event.type === "agent_end" || event.type === "agent_settled") {
    flushDeltaBatch(session.sessionId);
    if (event.type === "agent_end") {
      recordAgentEndOutcome(session, event);
    } else {
      const settled = resolveSettledCompletion(session, event);
      if (settled.shouldEmit) {
        if (settled.stopReason === "length") {
          emitRendererEvent("pi://update", {
            sessionId: session.sessionId,
            type: "agent_message_chunk",
            content: [
              {
                type: "text_delta",
                text: "\n\n> [Output token limit reached (`stopReason: length`). Send `continue` to resume or lower the Thinking level.]",
              },
            ],
          });
        }
        emitRendererEvent("pi://complete", {
          sessionId: session.sessionId,
          promptId: "",
          stopReason: settled.stopReason,
          errorMessage: settled.errorMessage,
          ...(settled.durationMs !== undefined ? { durationMs: settled.durationMs } : {}),
          ...(settledTelemetry ? { telemetry: settledTelemetry } : {}),
        });
      }
    }
  }

  emitNinsorSessionEvent(context, session, sessionEvent, undefined, (eventName: string, error: unknown) => {
    emitPluginEvent("agent/error", {
      sessionId: session.sessionId,
      operation: "event-dispatch",
      eventName,
      error: String(error),
    });
  });

  const pluginPayload = (() => {
    if (event.type !== "message_update" || !event.assistantMessageEvent) return sessionEvent;
    const { partial: _omittedPartial, ...restAme } = event.assistantMessageEvent;
    const { message: _omittedMessage, ...restSessionEvent } = sessionEvent as Record<string, unknown>;
    return {
      ...restSessionEvent,
      assistantMessageEvent: restAme,
    };
  })();

  const eventRecord = emitPluginEvent(eventNamespace(event.type ?? ""), pluginPayload);
  const canonicalType = canonicalEventNamespace(event.type ?? "");
  if (canonicalType) emitPluginEvent(canonicalType, pluginPayload);

  if (event.type === "session_info_changed" && typeof event.name === "string") {
    const trimmedTitle = event.name.trim();
    if (trimmedTitle && trimmedTitle !== "App") {
      emitPluginEvent("session/summary", { sessionId: session.sessionId, title: trimmedTitle });
      emitRendererEvent("pi://summary", { sessionId: session.sessionId, title: trimmedTitle });
    }
  }

  if (event.type === "session_compact") {
    const compactEv = event as {
      compactionEntry?: { tokensBefore?: number; tokensAfter?: number };
      reason?: string;
      willRetry?: boolean;
    };
    if (!compactEv.willRetry) {
      emitRendererEvent("pi://update", {
        sessionId: session.sessionId,
        type: "compaction_notice",
        ...(typeof compactEv.compactionEntry?.tokensBefore === "number"
          ? { tokensBefore: compactEv.compactionEntry.tokensBefore }
          : {}),
        ...(typeof compactEv.compactionEntry?.tokensAfter === "number"
          ? { tokensAfter: compactEv.compactionEntry.tokensAfter }
          : {}),
        ...(typeof compactEv.reason === "string" ? { reason: compactEv.reason } : {}),
      });
    }
  }

  if (event.type === "auto_retry_end" && event.success === false) {
    const error = event.finalError;
    markTurnErrorEmitted(session.sessionId);
    emitPluginEvent("turn/error", {
      sessionId: session.sessionId,
      kind: "error",
      ...(error ? { detail: String(error) } : {}),
    });
    emitRendererEvent("pi://turn-error", {
      sessionId: session.sessionId,
      kind: "error",
      ...(error ? { detail: String(error) } : {}),
    });
  }

  const wireEvent = {
    ...sessionEvent,
    eventVersion: eventRecord.eventVersion,
    sequence: eventRecord.sequence,
    sessionSequence: eventRecord.sessionSequence,
    timestamp: eventRecord.timestamp,
  };
  for (const handler of [...state.eventHandlers]) {
    try {
      handler(wireEvent as AgentSessionEvent);
    } catch (error) {
      console.error("[app] agent event handler failed", error);
      emitPluginEvent("agent/error", {
        sessionId: session.sessionId,
        operation: "renderer-event-dispatch",
        eventType: event.type,
        error: String(error),
      });
      emitRendererEvent("pi://agent-died", {
        sessionId: session.sessionId,
        reason: "session-event-handler-threw",
        detail: String(error),
        eventType: event.type,
      });
    }
  }
}

export function buildSessionEventSubscriber(
  deps: HandleSessionEventDeps,
): (event: NinsorAgentSessionEventLike, session: AgentSession) => void {
  return (event, session) => handleSessionEvent(deps, session, event);
}
