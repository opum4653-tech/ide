/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *
 *  Canonical SDK event model & Harness SSE mapper adapted from OpenHands SDK (MIT License).
 *--------------------------------------------------------------------------------------------*/

import { createParser } from "eventsource-parser";
import type { SdkSecurityRisk } from "./security";

export type SdkExecutionStatus =
  | "idle"
  | "running"
  | "waitingConfirmation"
  | "paused"
  | "finished"
  | "error";

export type SdkEventBase = {
  sessionId: string;
  sequence?: number;
  timestamp: number;
};

export type SdkMessageEvent = SdkEventBase & {
  kind: "message";
  role: "user" | "assistant" | "system";
  text: string;
  thought?: string;
  complete?: boolean;
};

export type SdkActionEvent = SdkEventBase & {
  kind: "action";
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  summary?: string;
  securityRisk: SdkSecurityRisk;
  securityReason?: string;
  thought?: string;
};

export type SdkObservationEvent = SdkEventBase & {
  kind: "observation";
  toolCallId: string;
  toolName: string;
  output: string;
  isError: boolean;
  actionSummary?: string;
  securityRisk?: SdkSecurityRisk;
  details?: Record<string, unknown>;
};

export type SdkSecurityAnalysisEvent = SdkEventBase & {
  kind: "securityAnalysis";
  toolCallId: string;
  toolName: string;
  risk: SdkSecurityRisk;
  reason: string;
};

export type SdkCriticResultEvent = SdkEventBase & {
  kind: "criticResult";
  passed: boolean;
  score: number;
  summary: string;
  missingChecks: string[];
};

export type SdkHookExecutionEvent = SdkEventBase & {
  kind: "hookExecution";
  hookName: string;
  phase: string;
  blocked: boolean;
  reason?: string;
};

export type SdkAgentErrorEvent = SdkEventBase & {
  kind: "error";
  message: string;
  code?: string;
  retryable?: boolean;
};

export type SdkStatusUpdateEvent = SdkEventBase & {
  kind: "statusUpdate";
  status: SdkExecutionStatus;
};

export type SdkFocusUpdateEvent = SdkEventBase & {
  kind: "focusUpdate";
  focus: string;
};

export type SdkEvent =
  | SdkMessageEvent
  | SdkActionEvent
  | SdkObservationEvent
  | SdkSecurityAnalysisEvent
  | SdkCriticResultEvent
  | SdkHookExecutionEvent
  | SdkAgentErrorEvent
  | SdkStatusUpdateEvent
  | SdkFocusUpdateEvent;

/**
 * Incremental Server-Sent Events (SSE) parser backed by official `eventsource-parser`.
 */
export class SseFrameBuffer {
  private readonly pending: unknown[] = [];
  private readonly parser = createParser({
    onEvent: (event) => {
      const data = event.data.trim();
      if (!data || data === "[DONE]") return;
      try {
        this.pending.push(JSON.parse(data));
      } catch {
        // Ignore malformed SSE comment/partial keepalive lines.
      }
    },
  });

  push(chunk: string): unknown[] {
    this.parser.feed(chunk);
    if (this.pending.length === 0) return [];
    return this.pending.splice(0, this.pending.length);
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function normalizeRisk(value: unknown): SdkSecurityRisk {
  return value === "low" || value === "medium" || value === "high" ? value : "unknown";
}

function extractTextContent(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value
    .map((item) => {
      const rec = asRecord(item);
      if (rec && typeof rec.text === "string") return rec.text;
      return typeof item === "string" ? item : "";
    })
    .filter(Boolean)
    .join("\n");
}

/**
 * Normalizes a HarnessServer envelope (`server-request` / `MuxFrame` / `HostFrame`) into zero or one typed `SdkEvent`.
 */
export function mapHarnessFrameToSdkEvent(raw: unknown): SdkEvent | null {
  const envelope = asRecord(raw);
  if (!envelope) return null;
  const payload = asRecord(envelope.payload) ?? envelope;
  const frameType = typeof payload.type === "string" ? payload.type : undefined;
  const sequence =
    typeof envelope.sequence === "number"
      ? envelope.sequence
      : typeof payload.sequence === "number"
        ? payload.sequence
        : undefined;
  const sessionId = typeof payload.sessionId === "string" ? payload.sessionId : "default";
  const timestamp = Date.now();

  if (frameType === "host/session-status") {
    return {
      kind: "statusUpdate",
      sessionId,
      sequence,
      timestamp,
      status: payload.running === true ? "running" : "idle",
    };
  }

  if (frameType === "host/agent-error") {
    return {
      kind: "error",
      sessionId,
      sequence,
      timestamp,
      message: typeof payload.message === "string" ? payload.message : "Agent error",
    };
  }

  if (frameType === "approval/requested") {
    return {
      kind: "securityAnalysis",
      sessionId,
      sequence,
      timestamp,
      toolCallId: typeof payload.approvalId === "string" ? payload.approvalId : "approval",
      toolName: typeof payload.toolName === "string" ? payload.toolName : "tool",
      risk: normalizeRisk(payload.securityRisk ?? "high"),
      reason: typeof payload.reason === "string" ? payload.reason : "Action requires confirmation",
    };
  }

  if (frameType === "session/event") {
    const inner = asRecord(payload.event);
    if (!inner) return null;
    const innerType = typeof inner.type === "string" ? inner.type : "";
    const eventSequence = typeof payload.sequence === "number" ? payload.sequence : sequence;

    if (innerType === "agent_start") {
      return { kind: "statusUpdate", sessionId, sequence: eventSequence, timestamp, status: "running" };
    }
    if (innerType === "agent_end") {
      return { kind: "statusUpdate", sessionId, sequence: eventSequence, timestamp, status: "finished" };
    }
    if (innerType === "tool_execution_start") {
      const args = asRecord(inner.args) ?? {};
      const details = asRecord(inner.details);
      const toolName = String(inner.toolName ?? "tool");
      if (toolName === "setFocus" && typeof args.focus === "string" && args.focus.trim()) {
        return {
          kind: "focusUpdate",
          sessionId,
          sequence: eventSequence,
          timestamp,
          focus: args.focus.trim(),
        };
      }
      return {
        kind: "action",
        sessionId,
        sequence: eventSequence,
        timestamp,
        toolCallId: String(inner.toolCallId ?? ""),
        toolName,
        args,
        summary: typeof details?.actionSummary === "string" ? details.actionSummary : undefined,
        securityRisk: normalizeRisk(details?.securityRisk),
        securityReason: typeof details?.securityReason === "string" ? details.securityReason : undefined,
      };
    }
    if (innerType === "tool_execution_end") {
      const result = asRecord(inner.result);
      const details = asRecord(result?.details);
      const toolName = String(inner.toolName ?? "tool");
      if (toolName === "setFocus" && typeof details?.focus === "string" && details.focus.trim()) {
        return {
          kind: "focusUpdate",
          sessionId,
          sequence: eventSequence,
          timestamp,
          focus: details.focus.trim(),
        };
      }
      return {
        kind: "observation",
        sessionId,
        sequence: eventSequence,
        timestamp,
        toolCallId: String(inner.toolCallId ?? ""),
        toolName,
        output: extractTextContent(result?.content ?? inner.result),
        isError: Boolean(inner.isError) || details?.ok === false,
        actionSummary: typeof details?.actionSummary === "string" ? details.actionSummary : undefined,
        securityRisk: details?.securityRisk ? normalizeRisk(details.securityRisk) : undefined,
        details,
      };
    }
    if (innerType === "critic_result") {
      return {
        kind: "criticResult",
        sessionId,
        sequence: eventSequence,
        timestamp,
        passed: Boolean(inner.passed),
        score: typeof inner.score === "number" ? inner.score : 0,
        summary: typeof inner.summary === "string" ? inner.summary : "",
        missingChecks: Array.isArray(inner.missingChecks)
          ? inner.missingChecks.map((x) => String(x))
          : [],
      };
    }
    if (innerType === "message_end" || innerType === "message") {
      const msg = asRecord(inner.message) ?? inner;
      const role = msg.role === "user" || msg.role === "system" ? msg.role : "assistant";
      return {
        kind: "message",
        sessionId,
        sequence: eventSequence,
        timestamp,
        role,
        text: extractTextContent(msg.content ?? msg.text),
        complete: innerType === "message_end",
      };
    }
  }

  return null;
}

/**
 * Maps a framework-agnostic `NormalizedAgentEvent` emitted by `@app/agent` (or any swapped
 * `IAgentRuntimeProvider`) into an SDK `SdkEvent` so external SDK consumers work uniformly
 * regardless of whether the backing agent is Harness/Pi, PortableAgentEngine, or a mock.
 */
export function mapNormalizedAgentEventToSdkEvent(raw: {
  type?: string;
  sessionId?: string;
  timestamp?: number;
  status?: "running" | "idle" | "finished" | "error";
  focus?: string;
  delta?: string;
  role?: "assistant" | "user" | "system";
  text?: string;
  toolCallId?: string;
  toolName?: string;
  args?: Readonly<Record<string, unknown>>;
  isError?: boolean;
  output?: string;
  requestId?: string;
  reason?: string;
  risk?: "low" | "medium" | "high";
  message?: string;
}): SdkEvent | null {
  const sessionId = typeof raw.sessionId === "string" && raw.sessionId ? raw.sessionId : "default";
  const timestamp = typeof raw.timestamp === "number" ? raw.timestamp : Date.now();
  switch (raw.type) {
    case "status":
      return {
        kind: "statusUpdate",
        sessionId,
        timestamp,
        status: raw.status === "running" ? "running" : raw.status === "finished" ? "finished" : "idle",
      };
    case "focus":
      return {
        kind: "focusUpdate",
        sessionId,
        timestamp,
        focus: raw.focus ?? "",
      };
    case "textDelta":
      return {
        kind: "message",
        sessionId,
        timestamp,
        role: "assistant",
        text: raw.delta ?? "",
        complete: false,
      };
    case "messageEnd":
      return {
        kind: "message",
        sessionId,
        timestamp,
        role: raw.role ?? "assistant",
        text: raw.text ?? "",
        complete: true,
      };
    case "toolStart":
      return {
        kind: "action",
        sessionId,
        timestamp,
        toolCallId: raw.toolCallId ?? "",
        toolName: raw.toolName ?? "tool",
        args: (raw.args as Record<string, unknown>) ?? {},
        securityRisk: normalizeRisk((raw as { securityRisk?: unknown }).securityRisk),
      };
    case "toolEnd":
      return {
        kind: "observation",
        sessionId,
        timestamp,
        toolCallId: raw.toolCallId ?? "",
        toolName: raw.toolName ?? "tool",
        output: raw.output ?? "",
        isError: Boolean(raw.isError),
      };
    case "approvalRequested":
      return {
        kind: "securityAnalysis",
        sessionId,
        timestamp,
        toolCallId: raw.requestId ?? "approval",
        toolName: raw.toolName ?? "tool",
        risk: normalizeRisk(raw.risk),
        reason: raw.reason ?? "Action requires confirmation",
      };
    case "error":
      return {
        kind: "error",
        sessionId,
        timestamp,
        message: raw.message ?? "Agent error",
      };
    default:
      return null;
  }
}
