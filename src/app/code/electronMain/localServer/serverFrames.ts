/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { IncomingMessage, ServerResponse } from "node:http";
import { createRpcId } from "@app/pluginHost";
import type { DeepSeekConnectionDispatchContext } from "../../../platform/agent/node/process/agentService";
import { verifyHarnessResumeToken } from "./serverResumeToken";
import type {
  Downlink,
  Frame,
  HarnessServerAgent,
  HarnessSessionCursor,
  HostFrame,
  MuxFrame,
  SessionFrame,
} from "./serverTypes";

const CORS_HEADERS: Readonly<Record<string, string>> = Object.freeze({
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "Authorization, Content-Type, X-App-Harness-Token, X-App-Client",
  "access-control-max-age": "600",
});

export function resolveAllowedCorsOrigin(req?: IncomingMessage): string | undefined {
  const origin = req?.headers.origin;
  if (typeof origin !== "string" || origin.length === 0) return undefined;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol === "app-file:" && parsed.hostname === "bundle") {
      return "app-file://bundle";
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function applyCorsHeaders(res: ServerResponse, req?: IncomingMessage): void {
  for (const [name, value] of Object.entries(CORS_HEADERS)) res.setHeader(name, value);
  const allowedOrigin = resolveAllowedCorsOrigin(req);
  if (allowedOrigin) {
    res.setHeader("access-control-allow-origin", allowedOrigin);
    res.setHeader("vary", "Origin");
  }
}

export function json(res: ServerResponse, status: number, value: unknown, req?: IncomingMessage): void {
  const body = JSON.stringify(value);
  applyCorsHeaders(res, req);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(body) });
  res.end(body);
}

export function requestAuthority(req: IncomingMessage): DeepSeekConnectionDispatchContext {
  const address = req.socket.remoteAddress;
  const authority = address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1" ? "loopback" : "trusted-host";
  const header = req.headers["x-app-client"];
  const caller = typeof header === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(header) ? header : authority;
  return { authority, caller };
}

export function frameEnvelope(
  frame: Frame,
  rpcId = createRpcId("event"),
  sequence?: number,
): { type: "server-request"; rpcId: string; method: string; payload: Frame; sequence?: number } {
  const payload = typeof sequence === "number" && !("sequence" in frame)
    ? ({ ...frame, sequence } as Frame)
    : frame;
  return { type: "server-request", rpcId, method: frame.type, payload, ...(typeof sequence === "number" ? { sequence } : {}) };
}

export function sessionIdOf(value: unknown): string | undefined {
  return value && typeof value === "object" && typeof (value as { sessionId?: unknown }).sessionId === "string"
    ? (value as { sessionId: string }).sessionId
    : undefined;
}

export function sessionSequenceOf(value: unknown): number | undefined {
  if (!value || typeof value !== "object") return undefined;
  const sequence = (value as { sessionSequence?: unknown }).sessionSequence;
  return typeof sequence === "number" && Number.isSafeInteger(sequence) && sequence >= 0 ? sequence : undefined;
}

export function parseSince(value: string | null): { sinceSequence?: number; sinceSessions?: HarnessSessionCursor } {
  if (!value) return {};
  const legacy = Number(value);
  if (Number.isSafeInteger(legacy) && legacy >= 0) return { sinceSequence: legacy };
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const sessions = Object.fromEntries(
      Object.entries(parsed)
        .filter(([sessionId, sequence]) => Boolean(sessionId) && typeof sequence === "number" && Number.isSafeInteger(sequence) && sequence >= -1)
        .map(([sessionId, sequence]) => [sessionId, sequence as number]),
    );
    return Object.keys(sessions).length > 0 ? { sinceSessions: sessions } : {};
  } catch {
    return {};
  }
}

export function resumeSince(
  token: string | null,
  secret: string | undefined,
  identity: string,
  clientIdentity?: string,
): { sinceSequence?: number; sinceSessions?: HarnessSessionCursor } {
  if (!token || !secret) return {};
  const cursor = verifyHarnessResumeToken(token, secret, identity, Date.now(), clientIdentity);
  if (!cursor) return {};
  return {
    ...(cursor.sequence === undefined ? {} : { sinceSequence: cursor.sequence }),
    ...(cursor.sessions === undefined ? {} : { sinceSessions: cursor.sessions }),
  };
}

export function recordSessionId(record: { payload: unknown; sessionId?: string }): string | undefined {
  return sessionIdOf(record.payload) ?? record.sessionId;
}

export function recordSessionSequence(record: { payload: unknown; sequence: number; sessionSequence?: number }): number {
  return record.sessionSequence ?? sessionSequenceOf(record.payload) ?? record.sequence;
}

export function recordAfterCursor(
  record: { payload: unknown; sequence: number; sessionSequence?: number },
  downlink: Pick<Downlink, "sinceSequence" | "sinceSessions">,
  kind: "mux" | "host",
): boolean {
  if (kind === "mux" && downlink.sinceSessions) {
    const sessionId = recordSessionId(record);
    return Boolean(sessionId) && recordSessionSequence(record) > (downlink.sinceSessions[sessionId!] ?? -1);
  }
  return downlink.sinceSequence === undefined || record.sequence > downlink.sinceSequence;
}

function objectPayload(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function pluginFrames(
  event: { type: string; payload: unknown; sequence?: number; sessionSequence?: number },
  agent?: HarnessServerAgent,
): { mux?: MuxFrame; host?: HostFrame; rpcId?: string } {
  const payload = objectPayload(event.payload);
  const sessionId = sessionIdOf(event.payload);
  const requestId = typeof payload.requestId === "string" ? payload.requestId : undefined;
  if (event.type === "session/projection" && sessionId && typeof payload.key === "string") {
    return { mux: { type: "session/projection", sessionId, key: payload.key, value: payload.value, seq: event.sessionSequence ?? event.sequence ?? 0 } };
  }
  if (event.type === "session/permission" && sessionId && requestId) {
    return { mux: { type: "approval/requested", sessionId, approvalId: requestId, toolName: typeof payload.toolName === "string" ? payload.toolName : "unknown", ...(typeof payload.reason === "string" ? { reason: payload.reason } : {}) }, rpcId: requestId };
  }
  if (event.type === "session/question" && sessionId && requestId) {
    return { mux: { type: "question/requested", sessionId, questionRpcId: requestId, questions: Array.isArray(payload.questions) ? payload.questions : [] }, rpcId: requestId };
  }
  if (event.type === "session/permission-resolved" && sessionId && requestId) {
    const outcome = payload.approved === true ? "approved" : payload.answered === false ? "cancelled" : "denied";
    return { mux: { type: "approval/resolved", sessionId, approvalId: requestId, outcome }, rpcId: requestId };
  }
  if (event.type === "session/question-resolved" && sessionId && requestId) {
    return { mux: { type: "question/resolved", sessionId, questionRpcId: requestId, outcome: payload.answered === false ? "cancelled" : "answered" }, rpcId: requestId };
  }
  if ((event.type === "session/jobs" || event.type === "subagent/start" || event.type === "subagent/end" || event.type === "subagent/settled" || event.type === "subagent/prompt") && sessionId) {
    if (!agent?.listSessionJobs) return {};
    const jobs = agent.listSessionJobs(sessionId) ?? [];
    return { mux: { type: "session/jobs", sessionId, jobs } };
  }
  if (event.type === "session/created" && sessionId) return { host: { type: "host/session-added", sessionId, blank: false, ...(typeof payload.cwd === "string" ? { cwd: payload.cwd } : {}) } };
  if ((event.type === "session/removed" || event.type === "session/deleted") && sessionId) return { host: { type: "host/session-removed", sessionId } };
  if (event.type === "session/status" && sessionId && typeof payload.running === "boolean") return { host: { type: "host/session-status", sessionId, running: payload.running } };
  if (event.type === "agent/error" && sessionId) return { host: { type: "host/agent-error", sessionId, message: typeof payload.error === "string" ? payload.error : JSON.stringify(event.payload) } };
  if (event.type === "workspace/changed" && payload.workspace !== undefined) return { host: { type: "host/workspace-changed", workspace: payload.workspace } };
  if (event.type === "workspace/removed" && typeof payload.workspaceId === "string") return { host: { type: "host/workspace-removed", workspaceId: payload.workspaceId } };
  if (event.type === "workspace/order-changed" && Array.isArray(payload.workspaceIds)) return { host: { type: "host/workspace-order-changed", workspaceIds: payload.workspaceIds.filter((item): item is string => typeof item === "string") } };
  if (event.type === "pi/extensions-resolved") {
    return {
      host: {
        type: "host/extensions-resolved",
        builtins: Array.isArray(payload.builtins) ? payload.builtins.filter((item): item is string => typeof item === "string") : [],
        paths: Array.isArray(payload.paths) ? payload.paths.filter((item): item is string => typeof item === "string") : [],
        availableBuiltins: Array.isArray(payload.availableBuiltins) ? payload.availableBuiltins.filter((item): item is string => typeof item === "string") : [],
        commands: Array.isArray(payload.commands) ? payload.commands.filter((item): item is string => typeof item === "string") : [],
      },
    };
  }
  if (event.type.startsWith("plugin/") || event.type === "profile/reloaded" || event.type === "profile/reload-failed" || event.type.startsWith("pi/extension")) {
    return { host: { type: "host/plugin-event", event: event.type, payload: event.payload } };
  }
  return { host: { type: "host/remote-event", event: event.type, args: Array.isArray(payload.args) ? payload.args : [event.payload] } };
}

export function sessionFrame(event: unknown, sequence?: number, globalSequence?: number): SessionFrame | undefined {
  const payload = objectPayload(event);
  const sessionId = sessionIdOf(event);
  if (!sessionId) return undefined;
  const sessionSequence = sessionSequenceOf(event) ?? (typeof sequence === "number" ? sequence : payload.sequence);
  return {
    type: "session/event",
    sessionId,
    event,
    ...(typeof sessionSequence === "number" ? { sequence: sessionSequence } : {}),
    ...(typeof globalSequence === "number" ? { eventSequence: globalSequence } : {}),
  };
}

export function sessionFrameForRecord(record: { payload: unknown; sequence: number; sessionSequence?: number }): SessionFrame | undefined {
  return sessionFrame(record.payload, record.sessionSequence ?? record.sequence, record.sequence);
}

export function cursorGapFrames(
  baselines: ReadonlyArray<{ sessionId: string; lastSeq: number }>,
  sinceSessions: HarnessSessionCursor | undefined,
  records: ReadonlyArray<{ payload: unknown; sequence: number; sessionSequence?: number; sessionId?: string }>,
): Array<{ sessionId: string; requested: number; lastSeq: number }> {
  if (!sinceSessions) return [];
  const lastSeqById = new Map(baselines.map((entry) => [entry.sessionId, entry.lastSeq]));
  const firstSeqById = new Map<string, number>();
  for (const record of records) {
    const sessionId = recordSessionId(record);
    if (!sessionId) continue;
    const sequence = recordSessionSequence(record);
    firstSeqById.set(sessionId, Math.min(firstSeqById.get(sessionId) ?? sequence, sequence));
  }
  const gaps: Array<{ sessionId: string; requested: number; lastSeq: number }> = [];
  for (const [sessionId, requested] of Object.entries(sinceSessions)) {
    if (!Number.isSafeInteger(requested) || requested < -1) continue;
    const lastSeq = lastSeqById.get(sessionId);
    if (lastSeq === undefined) continue;
    const earliestSeq = firstSeqById.get(sessionId);
    if (requested > lastSeq || (earliestSeq !== undefined && requested < earliestSeq - 1)) {
      gaps.push({ sessionId, requested, lastSeq });
    }
  }
  return gaps;
}

export function cursorGapFrame(
  gap: { sessionId: string; requested: number; lastSeq: number },
  records: ReadonlyArray<{ payload: unknown; sequence: number; sessionSequence?: number; sessionId?: string }>,
): MuxFrame {
  const earliestSeq = records
    .filter((record) => recordSessionId(record) === gap.sessionId)
    .map(recordSessionSequence)
    .reduce<number | undefined>((minimum, sequence) => Math.min(minimum ?? sequence, sequence), undefined);
  const retention = earliestSeq !== undefined && gap.requested < earliestSeq - 1;
  return {
    type: "session/cursor-gap",
    sessionId: gap.sessionId,
    requested: gap.requested,
    lastSeq: gap.lastSeq,
    ...(retention ? { reason: "retention" as const, earliestSeq } : { reason: "ahead" as const }),
  };
}

export async function readJsonBody(req: IncomingMessage, maxBytes = 16 * 1024 * 1024): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.from(chunk as Buffer);
    size += buffer.byteLength;
    if (size > maxBytes) throw Object.assign(new Error("request body is too large"), { statusCode: 413 });
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}
