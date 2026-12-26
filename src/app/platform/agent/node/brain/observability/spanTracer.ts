/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/observability/`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import { redactText } from "@app/loggingShared";
import { getAgentHostDeps } from "../../../common/contracts/hostDeps";
import { resolveTraceContext } from "./trace";

export interface BrainSpanHandle {
  readonly spanId: string;
  end: (extra?: Record<string, unknown>) => void;
}

export function startBrainSpan(
  name: string,
  meta?: { sessionId?: string; traceId?: string; parentSpanId?: string; detail?: string },
): BrainSpanHandle {
  const safeDetail = meta?.detail ? redactText(meta.detail) : undefined;
  const trace =
    meta?.traceId || !meta?.sessionId
      ? undefined
      : resolveTraceContext(meta.sessionId);
  const traceId = meta?.traceId ?? trace?.traceId;
  const diagnostics = getAgentHostDeps().diagnostics;
  const spanId =
    diagnostics?.beginSpan(`brain.${name}`, {
      ...(meta?.sessionId ? { sessionId: meta.sessionId } : {}),
      ...(traceId ? { traceId } : {}),
      ...(meta?.parentSpanId ? { parentSpanId: meta.parentSpanId } : {}),
      ...(safeDetail ? { detail: safeDetail } : {}),
    }) ?? `noop:${name}:${Date.now()}`;
  return {
    spanId,
    end: (extra) => {
      diagnostics?.endSpan(spanId, {
        category: "agent",
        warnThresholdMs: 20_000,
        ...(extra ? { detail: redactText(JSON.stringify(extra)).slice(0, 400) } : {}),
      });
    },
  };
}

export function recordBrainEvent(
  level: "debug" | "info" | "warn" | "error",
  message: string,
  meta?: { sessionId?: string; data?: Record<string, unknown> },
): void {
  const trace = meta?.sessionId ? resolveTraceContext(meta.sessionId) : undefined;
  getAgentHostDeps().diagnostics?.record("agent", message, {
    level,
    message: redactText(message),
    ...(meta?.sessionId ? { sessionId: meta.sessionId } : {}),
    ...(trace ? { traceId: trace.traceId } : {}),
    ...(meta?.data ? { meta: meta.data } : {}),
  });
}
