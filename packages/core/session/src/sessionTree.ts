/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SessionEntry, SessionManager, SessionTreeNode } from "@earendil-works/pi-coding-agent";

export type { SessionTreeNode } from "@earendil-works/pi-coding-agent";

export type SessionTreeBranchKind =
  | "message"
  | "compaction"
  | "branch_summary"
  | "model_change"
  | "thinking_level_change"
  | "custom"
  | "custom_message"
  | "label"
  | "session_info"
  | "other";

export interface SessionTreeBranch {
  id: string;
  parentId: string | null;
  branch: SessionTreeBranchKind;
   
  summary?: string;
  createdAt: string;
  children: SessionTreeBranch[];
}

export function branchKindOf(entry: SessionEntry): SessionTreeBranchKind {
  switch (entry.type) {
    case "message":
      return "message";
    case "compaction":
      return "compaction";
    case "branch_summary":
      return "branch_summary";
    case "model_change":
      return "model_change";
    case "thinking_level_change":
      return "thinking_level_change";
    case "custom":
      return "custom";
    case "custom_message":
      return "custom_message";
    case "label":
      return "label";
    case "session_info":
      return "session_info";
    default:
      return "other";
  }
}

const SUMMARY_CAP = 200;

export function entrySummary(entry: SessionEntry): string | undefined {
  switch (entry.type) {
    case "branch_summary":
    case "compaction":
      return entry.summary ? truncate(entry.summary, SUMMARY_CAP) : undefined;
    case "session_info":
      return entry.name ? truncate(entry.name, SUMMARY_CAP) : undefined;
    case "label":
      return entry.label ? truncate(entry.label, SUMMARY_CAP) : undefined;
    case "message": {
      const text = messageText(entry.message);
      return text ? truncate(text, SUMMARY_CAP) : undefined;
    }
    default:
      return undefined;
  }
}

function messageText(message: unknown): string | undefined {
  if (!message || typeof message !== "object" || !("content" in message)) return undefined;
  const content = (message as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const part of content) {
      if (part && typeof part === "object" && (part as { type?: unknown }).type === "text") {
        const text = (part as { text?: unknown }).text;
        if (typeof text === "string") parts.push(text);
      }
    }
    return parts.join(" ") || undefined;
  }
  return undefined;
}

function truncate(value: string, cap: number): string {
  if (value.length <= cap) return value;
  return `${value.slice(0, cap)}…`;
}

function projectNode(node: SessionTreeNode): SessionTreeBranch {
  return {
    id: node.entry.id,
    parentId: node.entry.parentId,
    branch: branchKindOf(node.entry),
    summary: entrySummary(node.entry),
    createdAt: node.entry.timestamp,
    children: node.children.map(projectNode),
  };
}

export function sessionTree(manager: SessionManager): SessionTreeBranch[] {
  return manager.getTree().map(projectNode);
}
