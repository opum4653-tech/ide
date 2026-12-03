/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { MessagePart, ToolCallView } from "@ninide/ui-state/session-store";

export type ToolCallCluster =
  | { kind: "parallel"; toolCallIds: string[]; toolCalls: ToolCallView[] }
  | { kind: "single"; toolCallId: string; toolCall: ToolCallView };

export type PartRenderable =
  | { type: "part"; part: MessagePart }
  | { type: "cluster"; cluster: Extract<ToolCallCluster, { kind: "parallel" }> };

export const DEFAULT_PARALLEL_WINDOW_MS = 15000;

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

export function buildPartRenderables(parts: readonly MessagePart[]): PartRenderable[] {
  const clusters = clusterToolCalls(parts);
  const byFirstId = new Map<string, Extract<ToolCallCluster, { kind: "parallel" }>>();
  const consumed = new Set<string>();
  for (const cluster of clusters) {
    if (cluster.kind !== "parallel") continue;
    byFirstId.set(cluster.toolCallIds[0], cluster);
    for (const id of cluster.toolCallIds) consumed.add(id);
  }
  const out: PartRenderable[] = [];
  for (const part of parts) {
    if (part.kind !== "tool_call") {
      out.push({ type: "part", part });
      continue;
    }
    const id = part.toolCall.toolCallId;
    const cluster = byFirstId.get(id);
    if (cluster) {
      out.push({ type: "cluster", cluster });
      continue;
    }
    if (consumed.has(id)) continue;
    out.push({ type: "part", part });
  }
  return out;
}
