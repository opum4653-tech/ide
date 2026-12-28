/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentPromptOptions, AgentTraceOptions } from "./agentBridge";

export type AgentPayloadRecord = Record<string, unknown>;

export interface AgentInitPayload {
  cwd?: string;
  traceId?: string;
}

export interface AgentNewSessionPayload {
  cwd?: string;
  modelId?: string;
  traceId?: string;
}

export interface AgentPromptPayload {
  text: string;
  sessionId?: string;
  traceId?: string;
  autoMode?: boolean;
}

export interface AgentAbortPayload {
  sessionId?: string;
  traceId?: string;
}

export interface AgentSetModelPayload {
  modelId: string;
  sessionId?: string;
  traceId?: string;
}

export interface AgentEventLogQueryPayload {
  sessionId?: string;
  sinceSequence?: number;
  limit?: number;
}

export interface AgentDeepSeekCordisInvokePayload {
  service: string;
  method: string;
  args?: readonly unknown[] | Record<string, unknown>;
  parameters?: readonly string[];
}

export function parseRecordValue(value: unknown, label: string): AgentPayloadRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value as AgentPayloadRecord;
}

export function parseRequiredString(value: unknown, label: string): string {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value.trim();
}

export function parseOptionalString(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  return parseRequiredString(value, label);
}

export function parseRequiredBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    throw new Error(`${label} must be a boolean`);
  }
  return value;
}

export function parseOptionalBoolean(value: unknown, label: string): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  return parseRequiredBoolean(value, label);
}

export function parseOptionalFiniteInteger(
  value: unknown,
  label: string,
  min: number,
  max: number,
): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${label} must be an integer between ${min} and ${max}`);
  }
  return value;
}

export function parseTraceOptions(options: unknown): AgentTraceOptions | undefined {
  if (options === undefined || options === null) return undefined;
  const record = parseRecordValue(options, "trace options");
  const traceId = parseOptionalString(record.traceId, "traceId");
  return traceId === undefined ? undefined : { traceId };
}

export function parseAgentInitArgs(cwd?: unknown, options?: unknown): AgentInitPayload | undefined {
  const parsedCwd = parseOptionalString(cwd, "cwd");
  const parsedTrace = parseTraceOptions(options);
  if (parsedCwd === undefined && parsedTrace?.traceId === undefined) {
    return undefined;
  }
  return {
    ...(parsedCwd === undefined ? {} : { cwd: parsedCwd }),
    ...(parsedTrace?.traceId === undefined ? {} : { traceId: parsedTrace.traceId }),
  };
}

export function parseAgentNewSessionArgs(
  cwd?: unknown,
  modelId?: unknown,
  options?: unknown,
): AgentNewSessionPayload | undefined {
  const parsedCwd = parseOptionalString(cwd, "cwd");
  const parsedModelId = parseOptionalString(modelId, "modelId");
  const parsedTrace = parseTraceOptions(options);
  if (
    parsedCwd === undefined
    && parsedModelId === undefined
    && parsedTrace?.traceId === undefined
  ) {
    return undefined;
  }
  return {
    ...(parsedCwd === undefined ? {} : { cwd: parsedCwd }),
    ...(parsedModelId === undefined ? {} : { modelId: parsedModelId }),
    ...(parsedTrace?.traceId === undefined ? {} : { traceId: parsedTrace.traceId }),
  };
}

export function parseAgentPromptArgs(
  text: unknown,
  sessionId?: unknown,
  options?: unknown,
): AgentPromptPayload {
  const parsedText = parseRequiredString(text, "prompt");
  const parsedSessionId = parseOptionalString(sessionId, "sessionId");
  let traceId: string | undefined;
  let autoMode: boolean | undefined;
  if (options !== undefined && options !== null) {
    const record = parseRecordValue(options, "prompt options");
    traceId = parseOptionalString(record.traceId, "traceId");
    autoMode = parseOptionalBoolean(record.autoMode, "autoMode");
  }
  const _typed: AgentPromptOptions | undefined = options as AgentPromptOptions | undefined;
  void _typed;
  return {
    text: parsedText,
    ...(parsedSessionId === undefined ? {} : { sessionId: parsedSessionId }),
    ...(traceId === undefined ? {} : { traceId }),
    ...(autoMode === true ? { autoMode: true } : {}),
  };
}

export function parseAgentAbortArgs(
  sessionId?: unknown,
  options?: unknown,
): AgentAbortPayload | undefined {
  const parsedSessionId = parseOptionalString(sessionId, "sessionId");
  const parsedTrace = parseTraceOptions(options);
  if (parsedSessionId === undefined && parsedTrace?.traceId === undefined) {
    return undefined;
  }
  return {
    ...(parsedSessionId === undefined ? {} : { sessionId: parsedSessionId }),
    ...(parsedTrace?.traceId === undefined ? {} : { traceId: parsedTrace.traceId }),
  };
}

export function parseAgentSetModelArgs(
  modelId: unknown,
  sessionId?: unknown,
  options?: unknown,
): AgentSetModelPayload {
  const parsedModelId = parseRequiredString(modelId, "modelId");
  const parsedSessionId = parseOptionalString(sessionId, "sessionId");
  const parsedTrace = parseTraceOptions(options);
  return {
    modelId: parsedModelId,
    ...(parsedSessionId === undefined ? {} : { sessionId: parsedSessionId }),
    ...(parsedTrace?.traceId === undefined ? {} : { traceId: parsedTrace.traceId }),
  };
}

export function parseAgentEventLogQuery(
  query?: unknown,
): AgentEventLogQueryPayload | undefined {
  if (query === undefined || query === null) return undefined;
  const record = parseRecordValue(query, "event log query");
  const sessionId = parseOptionalString(record.sessionId, "sessionId");
  const sinceSequence = parseOptionalFiniteInteger(
    record.sinceSequence,
    "sinceSequence",
    0,
    Number.MAX_SAFE_INTEGER,
  );
  const limit = parseOptionalFiniteInteger(record.limit, "limit", 1, 2000);
  return {
    ...(sessionId === undefined ? {} : { sessionId }),
    ...(sinceSequence === undefined ? {} : { sinceSequence }),
    ...(limit === undefined ? {} : { limit }),
  };
}

export function parseDeepSeekCordisInvokeRequest(
  request: unknown,
): AgentDeepSeekCordisInvokePayload {
  const record = parseRecordValue(request, "DeepSeek Cordis invocation payload");
  const service = parseRequiredString(record.service, "service");
  const method = parseRequiredString(record.method, "method");

  let args: readonly unknown[] | Record<string, unknown> | undefined;
  if (record.args !== undefined) {
    if (Array.isArray(record.args)) {
      args = record.args;
    } else {
      args = parseRecordValue(record.args, "args");
    }
  }

  let parameters: readonly string[] | undefined;
  if (record.parameters !== undefined) {
    if (!Array.isArray(record.parameters)) {
      throw new Error("parameters must be an array of strings");
    }
    parameters = record.parameters.map((entry, idx) =>
      parseRequiredString(entry, `parameters[${idx}]`),
    );
  }

  return {
    service,
    method,
    ...(args === undefined ? {} : { args }),
    ...(parameters === undefined ? {} : { parameters }),
  };
}

export type AppThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";

const THINKING_LEVELS: readonly AppThinkingLevel[] = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
];

export function thinkingLevel(value: unknown, label = "thinking level"): AppThinkingLevel {
  if (typeof value !== "string" || !THINKING_LEVELS.includes(value as AppThinkingLevel)) {
    throw new Error(`${label} must be one of: ${THINKING_LEVELS.join(", ")}`);
  }
  return value as AppThinkingLevel;
}

export function optionalThinkingLevel(
  value: unknown,
  label = "thinking level",
): AppThinkingLevel | undefined {
  if (value === undefined || value === null) return undefined;
  return thinkingLevel(value, label);
}

const RECOVERABLE_ERROR_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "EPIPE",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ERR_STREAM_DESTROYED",
  "ERR_IPC_CHANNEL_CLOSED",
  "SQLITE_BUSY",
  "ENOENT",
  "EACCES",
  "EPERM",
  "ABORT_ERR",
]);

export function isRecoverableMainError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as { code?: unknown; name?: unknown; message?: unknown };
  if (typeof record.code === "string" && RECOVERABLE_ERROR_CODES.has(record.code)) return true;
  if (record.name === "AbortError") return true;
  const msg = typeof record.message === "string" ? record.message : "";
  return /ECONNRESET|EPIPE|ERR_STREAM_DESTROYED|aborted|socket hang up|SQLITE_BUSY/i.test(msg);
}

const BLOCKED_URL_SCHEMES = new Set([
  "file:",
  "javascript:",
  "data:",
  "vbscript:",
  "electron:",
  "chrome:",
  "chrome-extension:",
  "chrome-search:",
  "devtools:",
  "view-source:",
  "filesystem:",
]);

export function validateNavigationUrl(
  rawInput: string,
): { ok: true; url: string } | { ok: false; error: string } {
  const trimmed = String(rawInput ?? "").trim();
  if (!trimmed || trimmed === "about:blank") {
    return { ok: true, url: "about:blank" };
  }

  let candidate = trimmed;
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(\/.*|\?.*|#.*)?$/i.test(trimmed)) {
    candidate = `http://${trimmed}`;
  } else {
    const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$/.exec(trimmed);
    if (schemeMatch) {
      const scheme = `${schemeMatch[1].toLowerCase()}:`;
      if (BLOCKED_URL_SCHEMES.has(scheme)) {
        if (scheme === "file:" || scheme === "chrome-extension:" || scheme === "chrome:") {
          return {
            ok: false,
            error: `Blocked unsafe URL scheme: ${scheme}. Only http:// and https:// pages can be opened in the official browser.`,
          };
        }
        return { ok: false, error: `Blocked unsafe URL scheme: ${scheme}` };
      }
      if (scheme !== "http:" && scheme !== "https:") {
        return { ok: false, error: `Unsupported protocol: ${scheme}. Only http:// and https:// are permitted.` };
      }
    } else if (!/\s/.test(trimmed) && /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed)) {
      candidate = `https://${trimmed}`;
    } else {
      candidate = `https://duckduckgo.com/?q=${encodeURIComponent(trimmed)}`;
    }
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: `Disallowed protocol: ${parsed.protocol}` };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: `Invalid URL: ${trimmed}` };
  }
}
