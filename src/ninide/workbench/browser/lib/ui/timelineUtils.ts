/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@ninide/nls";
import { shortModelLabel } from "@ninide/ui-shared";

import type { ChatMessage } from "@ninide/ui-state/session-store";

export type TimelineMessage = Omit<ChatMessage, "createdAt"> & {
  modelId?: string;
  createdAt?: string | number;
};

export type TimelineNode =
  | { kind: "date-divider"; label: string; key: string }
  | { kind: "model-divider"; label: string; key: string }
  | { kind: "message"; message: TimelineMessage; index: number };

export function buildTimeline(messages: TimelineMessage[]): TimelineNode[] {
  const nodes: TimelineNode[] = [];
  let prevDay: string | null = null;
  let prevModel: string | undefined;
  messages.forEach((m, i) => {
     
    if (m.createdAt != null) {
      const day = dayLabel(m.createdAt);
      if (day && day !== prevDay) {
        nodes.push({ kind: "date-divider", label: day, key: `date-${day}-${i}` });
        prevDay = day;
      }
    }
     
    if (m.modelId && m.modelId !== prevModel) {
      nodes.push({
        kind: "model-divider",
        label: localize("timeline.switchedModel", "Switched to {0}", shortModelLabel(m.modelId) || m.modelId),
        key: `model-${m.modelId}-${i}`,
      });
      prevModel = m.modelId;
    }
    nodes.push({ kind: "message", message: m, index: i });
  });
  return nodes;
}

export function dayLabel(ts: string | number): string | null {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function isModelSwitch(a: TimelineMessage, b: TimelineMessage): boolean {
  return !!a.modelId && !!b.modelId && a.modelId !== b.modelId;
}

export function countModelSwitches(messages: TimelineMessage[]): number {
  let n = 0;
  let prev: string | undefined;
  for (const m of messages) {
    if (m.modelId && m.modelId !== prev) {
      if (prev !== undefined) n++;
      prev = m.modelId;
    }
  }
  return n;
}

import {
  clusterToolCalls,
  type ToolCallCluster,
} from "./messagePartRenderables";

export { clusterToolCalls, DEFAULT_PARALLEL_WINDOW_MS } from "./messagePartRenderables";
export type { ToolCallCluster, PartRenderable } from "./messagePartRenderables";

export function groupParallelToolCalls(
  messages: Array<Pick<ChatMessage, "role" | "parts">>,
  windowMs: number = 3000,
): ToolCallCluster[] {
  const all: ToolCallCluster[] = [];
  for (const m of messages) {
    if (m.role !== "assistant") continue;
    all.push(...clusterToolCalls(m.parts, windowMs));
  }
  return all;
}

export function countParallelClusters(clusters: readonly ToolCallCluster[]): number {
  return clusters.filter((c) => c.kind === "parallel").length;
}

export { shortModelLabel };
