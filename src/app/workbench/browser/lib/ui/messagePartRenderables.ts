/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { MessagePart, ToolCallView } from "@app/ui-state/session-store";

export type ToolCallCluster =
  | { kind: "parallel"; toolCallIds: string[]; toolCalls: ToolCallView[] }
  | { kind: "single"; toolCallId: string; toolCall: ToolCallView };

export type ActivityGroupPart = Extract<MessagePart, { kind: "thought" | "tool_call" }>;

export interface ActivityGroupCluster {
  kind: "parallel";
  groupKey: string;
  parts: ActivityGroupPart[];
  toolCallIds: string[];
  toolCalls: ToolCallView[];
}

export type PartRenderable =
  | { type: "part"; part: MessagePart }
  | { type: "cluster"; cluster: ActivityGroupCluster };

export const DEFAULT_PARALLEL_WINDOW_MS = 15000;

const GROUP_BREAKER_TOOL_KINDS = new Set([
  "askquestions",
  "ask_questions",
  "switchagent",
  "switch_agent",
  "planapproval",
  "plan_approval",
]);

const EDIT_TOOL_KINDS = new Set([
  "edit",
  "edit_file",
  "multiedit",
  "multi_edit",
  "write",
  "write_file",
  "create_file",
  "insert_edit",
  "apply_patch",
  "astrename",
  "astimports",
  "codeformat",
]);

export function isEditToolKind(tc: Pick<ToolCallView, "kind" | "content">): boolean {
  const k = (tc.kind || "").trim().toLowerCase();
  if (EDIT_TOOL_KINDS.has(k)) return true;
  if (Array.isArray(tc.content) && tc.content.some((c) => c.type === "diff")) return true;
  return false;
}

export function clusterToolCalls(
  parts: readonly MessagePart[],
  windowMs: number = DEFAULT_PARALLEL_WINDOW_MS,
): ToolCallCluster[] {
  const clusters: ToolCallCluster[] = [];
  let buffer: { id: string; tc: ToolCallView; startedAt: number }[] = [];

  const flushBuffer = () => {
    if (buffer.length === 0) return;
    if (buffer.length === 1) {
      clusters.push({ kind: "single", toolCallId: buffer[0].id, toolCall: buffer[0].tc });
    } else {
      clusters.push({
        kind: "parallel",
        toolCallIds: buffer.map((b) => b.id),
        toolCalls: buffer.map((b) => b.tc),
      });
    }
    buffer = [];
  };

  let prevStart: number | null = null;
  for (const p of parts) {
    if (p.kind !== "tool_call") {
      flushBuffer();
      prevStart = null;
      continue;
    }
    const tc = p.toolCall;
    if (isEditToolKind(tc)) {
      flushBuffer();
      clusters.push({ kind: "single", toolCallId: tc.toolCallId, toolCall: tc });
      prevStart = null;
      continue;
    }
    const startedAt = tc.startedAt;
     
    if (typeof startedAt !== "number") {
      flushBuffer();
      clusters.push({ kind: "single", toolCallId: tc.toolCallId, toolCall: tc });
      prevStart = null;
      continue;
    }
    if (prevStart !== null && Math.abs(startedAt - prevStart) > windowMs) {
      flushBuffer();
    }
    buffer.push({ id: tc.toolCallId, tc, startedAt });
    prevStart = startedAt;
  }
  flushBuffer();
  return clusters;
}

function isBreakerToolCall(tc: ToolCallView): boolean {
  if (isEditToolKind(tc)) return true;
  const k = (tc.kind || "").trim().toLowerCase();
  return GROUP_BREAKER_TOOL_KINDS.has(k);
}

/**
 * Builds chat-panel renderables using OpenHands `groupEvents` continuity rules:
 * consecutive `thought` + non-breaker `tool_call` parts fold into a single live
 * collapsible activity group until a real group breaker (visible assistant text,
 * file edit/diff card, interactive question, or file attachment) appears.
 */
export function buildPartRenderables(
  parts: readonly MessagePart[],
  options: { isStreaming?: boolean } = {},
): PartRenderable[] {
  const out: PartRenderable[] = [];
  let run: {
    startIndex: number;
    groupKey: string;
    parts: ActivityGroupPart[];
    toolCalls: ToolCallView[];
  } | null = null;

  const ensureRun = (index: number, seedPart: ActivityGroupPart) => {
    if (!run) {
      const groupKey =
        seedPart.kind === "tool_call"
          ? `phase-tool-${seedPart.toolCall.toolCallId}`
          : `phase-thought-${index}`;
      run = {
        startIndex: index,
        groupKey,
        parts: [],
        toolCalls: [],
      };
    }
    return run;
  };

  const flushRun = (isTrailing: boolean) => {
    if (!run) return;
    const activeTrailing = Boolean(options.isStreaming) && isTrailing;
    // OpenHands `minSize = 1` invariant for tool runs: fold any run with >= 1 tool_call
    // (or active streaming thought-before-tool) cleanly into the group shell so a lone
    // tool never remounts/jumps when a second tool or thought arrives.
    const shouldFold =
      run.toolCalls.length >= 1 ||
      (activeTrailing && run.parts.length >= 1);

    if (shouldFold) {
      out.push({
        type: "cluster",
        cluster: {
          kind: "parallel",
          groupKey: run.groupKey,
          parts: run.parts,
          toolCallIds: run.toolCalls.map((tc) => tc.toolCallId),
          toolCalls: run.toolCalls,
        },
      });
    } else {
      for (const p of run.parts) {
        out.push({ type: "part", part: p });
      }
    }
    run = null;
  };

  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i]!;
    if (part.kind === "thought") {
      const current = ensureRun(i, part);
      current.parts.push(part);
      continue;
    }
    if (part.kind === "tool_call") {
      if (isBreakerToolCall(part.toolCall)) {
        flushRun(false);
        out.push({ type: "part", part });
        continue;
      }
      const current = ensureRun(i, part);
      current.parts.push(part);
      current.toolCalls.push(part.toolCall);
      continue;
    }
    if (part.kind === "text" && !part.text.trim()) {
      // Ignore empty whitespace-only streaming text deltas so they do not fragment active groups.
      continue;
    }
    flushRun(false);
    out.push({ type: "part", part });
  }

  flushRun(true);
  return out;
}

export function hasLiveTrailingActivityGroup(
  parts: readonly MessagePart[],
  isStreaming: boolean,
): boolean {
  if (!isStreaming || parts.length === 0) return false;
  const renderables = buildPartRenderables(parts, { isStreaming });
  return renderables.length > 0 && renderables[renderables.length - 1]?.type === "cluster";
}
