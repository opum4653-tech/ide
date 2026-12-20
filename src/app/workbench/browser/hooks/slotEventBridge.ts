/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { NormalizedAgentEvent } from "@app/platform-agent/common";
import type { PermissionRequest } from "@app/shared-types";
import { usePermissionStore } from "@app/ui-state/permission-store";
import { useSessionStore } from "@app/ui-state/session-store";

/**
 * Translates normalized external-slot events (`app://agent-slot-event`) into Workbench store
 * mutations without duplicating `"builtin"` events already carried over `pi://update`.
 */
export function applySlotNormalizedEvent(
  event: NormalizedAgentEvent,
  activeProviderId: string | null | undefined,
): boolean {
  if (event.type === "slotChanged") return false;
  if (!activeProviderId || activeProviderId === "builtin") return false;

  const store = useSessionStore.getState();
  const sid = event.sessionId;
  const isForeground = !store.sessionId || store.sessionId === sid;

  switch (event.type) {
    case "status": {
      if (event.status === "running") {
        if (isForeground) {
          if (!store.streamingMessageId) store.beginStreamingMessage();
          store.setStreaming(true);
        } else {
          store.setSessionStreaming(sid, true);
        }
      } else if (event.status === "finished" || event.status === "idle") {
        if (isForeground) {
          store.finishStreamingMessage();
          store.setStreaming(false);
        } else {
          store.finishBackgroundStreaming(sid);
        }
      } else if (event.status === "error") {
        if (isForeground) {
          store.abandonStreamingMessage("External provider error", { message: "External provider error" });
          store.setStreaming(false);
        } else {
          store.abandonBackgroundStreaming(sid, "External provider error", { message: "External provider error" });
        }
      }
      return true;
    }
    case "focus": {
      if (event.focus.trim()) store.setLiveFocus(sid, event.focus);
      return true;
    }
    case "thoughtDelta": {
      if (isForeground) {
        if (!store.streamingMessageId) store.beginStreamingMessage();
        store.applyPhaseEvent({ type: "thought_delta" });
        store.appendStreamingDelta(event.delta, "thought");
      } else {
        store.applyBackgroundDelta(sid, event.delta, "thought");
      }
      return true;
    }
    case "textDelta": {
      if (isForeground) {
        if (!store.streamingMessageId) store.beginStreamingMessage();
        store.completeStreamingThoughts();
        store.applyPhaseEvent({ type: "text_delta" });
        store.appendStreamingDelta(event.delta, "text");
      } else {
        store.completeBackgroundThoughts(sid);
        store.applyBackgroundDelta(sid, event.delta, "text");
      }
      return true;
    }
    case "messageEnd": {
      if (event.role === "assistant" && event.text) {
        if (isForeground) {
          store.reconcileStreamingText(event.text);
        } else {
          store.reconcileBackgroundText(sid, event.text);
        }
      }
      return true;
    }
    case "toolStart": {
      if (isForeground) {
        store.completeStreamingThoughts();
        store.applyPhaseEvent({ type: "tool_start", toolCallId: event.toolCallId, toolName: event.toolName });
        if (!useSessionStore.getState().streamingMessageId) store.beginStreamingMessage();
        useSessionStore.setState((s) => ({
          messages: s.messages.map((m) =>
            m.id === s.streamingMessageId
              ? {
                  ...m,
                  parts: m.parts.concat({
                    kind: "tool_call",
                    toolCall: {
                      toolCallId: event.toolCallId,
                      title: event.toolName,
                      kind: event.toolName,
                      status: "in_progress",
                      rawInput: event.args ?? {},
                      content: [],
                      startedAt: event.timestamp,
                    },
                  }),
                }
              : m,
          ),
        }));
      } else {
        store.applyBackgroundToolCall(sid, {
          toolCallId: event.toolCallId,
          title: event.toolName,
          kind: event.toolName,
          status: "in_progress",
          rawInput: event.args ?? {},
          content: [],
          startedAt: event.timestamp,
        });
      }
      return true;
    }
    case "toolEnd": {
      const content = event.output ? [{ type: "text" as const, text: event.output }] : [];
      if (isForeground) {
        store.applyPhaseEvent({
          type: "tool_end",
          toolCallId: event.toolCallId,
          status: event.isError ? "failed" : "completed",
        });
        useSessionStore.setState((s) => ({
          messages: s.messages.map((m) => ({
            ...m,
            parts: m.parts.map((p) =>
              p.kind === "tool_call" && p.toolCall.toolCallId === event.toolCallId
                ? {
                    ...p,
                    toolCall: {
                      ...p.toolCall,
                      status: event.isError ? "failed" : "completed",
                      content,
                      completedAt: event.timestamp,
                    },
                  }
                : p,
            ),
          })),
        }));
      } else {
        store.applyBackgroundToolCall(sid, {
          toolCallId: event.toolCallId,
          title: event.toolName,
          kind: event.toolName,
          status: event.isError ? "failed" : "completed",
          content,
          completedAt: event.timestamp,
        });
      }
      return true;
    }
    case "approvalRequested": {
      const req: PermissionRequest = {
        requestId: event.requestId,
        sessionId: sid,
        toolCallId: event.requestId,
        title: `${event.toolName}: ${event.reason}`,
        toolKind: event.toolName,
        rawInput: { reason: event.reason, risk: event.risk },
        options: [
          { optionId: "allow", kind: "allow", title: "Allow" },
          { optionId: "allow_session", kind: "allow_session", title: "Allow in this session" },
          { optionId: "deny", kind: "deny", title: "Deny" },
        ],
      };
      usePermissionStore.getState().request(req);
      return true;
    }
    case "telemetry": {
      const m = event.metrics;
      if (isForeground) {
        store.finishStreamingMessage({
          ...(m.metricAvailability?.outputTokens ? { outputTokens: m.outputTokens } : {}),
          ...(m.metricAvailability?.uncachedInputTokens ? { inputTokens: m.uncachedInputTokens } : {}),
          ...(m.totalDurationMs > 0 ? { durationMs: m.totalDurationMs } : {}),
        });
      } else {
        store.applyBackgroundUsage(sid, {
          ...(m.metricAvailability?.uncachedInputTokens ? { inputTokens: m.uncachedInputTokens } : {}),
          ...(m.metricAvailability?.outputTokens ? { outputTokens: m.outputTokens } : {}),
        });
      }
      return true;
    }
    case "error": {
      if (isForeground) {
        store.abandonStreamingMessage(event.message, { message: event.message });
        store.setStreaming(false);
      } else {
        store.abandonBackgroundStreaming(sid, event.message, { message: event.message });
      }
      return true;
    }
    default:
      return false;
  }
}
