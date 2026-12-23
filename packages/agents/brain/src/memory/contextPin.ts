/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Nous Research Hermes Agent (`agent/context_pin.py` & `agent/context_breakdown.py`):
 *  Copyright (c) 2025 Nous Research — MIT License.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { product } from "@app/product";
import { countTextTokens } from "../../../../../src/app/code/electronMain/host/context/tokenCount";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import { isWithinRoot } from "../../../tools/src/fs/workspace/paths";
import type { BrainProcessor, ProcessInputStepArgs } from "../processors/processorTypes";

export const MAX_PINNED_ITEMS = 12;
export const MAX_PINNED_CHARS = 2000;

export interface CanonicalPinRecord {
  key: string;
  note?: string;
  pinnedAt: string;
}

function isSymlinkEscapingRoot(rootReal: string, targetPath: string): boolean {
  if (!existsSync(targetPath)) return false;
  try {
    const stat = lstatSync(targetPath);
    if (stat.isSymbolicLink()) {
      const targetReal = realpathSync(targetPath);
      return !isWithinRoot(rootReal, targetReal);
    }
    const targetReal = realpathSync(targetPath);
    return !isWithinRoot(rootReal, targetReal);
  } catch {
    return true;
  }
}

export function resolveCanonicalPinsFile(workspaceRoot: string): string | null {
  const trimmed = workspaceRoot.trim();
  if (!trimmed) return null;
  const root = resolve(trimmed);
  let rootReal = root;
  if (existsSync(root)) {
    try {
      rootReal = realpathSync(root);
    } catch {
      return null;
    }
  }
  const dataDir = join(root, product.dataFolderName);
  const workflowDir = join(dataDir, "workflow");
  const pinsFile = join(workflowDir, "pins.json");
  if (!isWithinRoot(root, pinsFile)) return null;
  if (
    isSymlinkEscapingRoot(rootReal, dataDir) ||
    isSymlinkEscapingRoot(rootReal, workflowDir) ||
    isSymlinkEscapingRoot(rootReal, pinsFile)
  ) {
    return null;
  }
  return pinsFile;
}

export function readCanonicalWorkspacePins(workspaceRoot: string): PinnedContextEntry[] {
  const pinsFile = resolveCanonicalPinsFile(workspaceRoot);
  if (!pinsFile || !existsSync(pinsFile)) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(pinsFile, "utf8"));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const entries: PinnedContextEntry[] = [];
  const seenKeys = new Set<string>();
  for (const raw of parsed) {
    if (!raw || typeof raw !== "object") continue;
    const obj = raw as { key?: unknown; note?: unknown; content?: unknown; label?: unknown; pinnedAt?: unknown };
    const key = typeof obj.key === "string" ? obj.key.trim().slice(0, 256) : "";
    if (!key || seenKeys.has(key)) continue;
    seenKeys.add(key);
    const rawNote =
      typeof obj.note === "string"
        ? obj.note
        : typeof obj.content === "string"
          ? obj.content
          : "";
    const content = rawNote.trim().slice(0, MAX_PINNED_CHARS);
    const label = (typeof obj.label === "string" && obj.label.trim() ? obj.label : key).trim().slice(0, 120);
    const pinnedAt =
      typeof obj.pinnedAt === "number" && Number.isFinite(obj.pinnedAt)
        ? obj.pinnedAt
        : typeof obj.pinnedAt === "string"
          ? Number.isFinite(Date.parse(obj.pinnedAt))
            ? Date.parse(obj.pinnedAt)
            : 0
          : 0;
    entries.push({ key, label, content, pinnedAt });
    if (entries.length >= MAX_PINNED_ITEMS) break;
  }
  return entries;
}

export function writeCanonicalWorkspacePins(workspaceRoot: string, records: readonly CanonicalPinRecord[]): void {
  const root = resolve(workspaceRoot.trim());
  const workflowDir = join(root, product.dataFolderName, "workflow");
  const pinsFile = resolveCanonicalPinsFile(root);
  if (!pinsFile) {
    throw new Error("Refusing to write pins outside workspace boundary.");
  }
  mkdirSync(workflowDir, { recursive: true });
  // Re-verify after directory creation to block symlink/TOCTOU escapes
  if (!resolveCanonicalPinsFile(root)) {
    throw new Error("Refusing to write pins through symlink escaping workspace.");
  }
  const bounded = records.slice(0, MAX_PINNED_ITEMS);
  const tmpFile = join(workflowDir, `pins.json.${process.pid}.${Date.now()}.tmp`);
  try {
    writeFileSync(tmpFile, `${JSON.stringify(bounded, null, 2)}\n`, "utf8");
    renameSync(tmpFile, pinsFile);
  } catch (err) {
    try {
      if (existsSync(tmpFile)) rmSync(tmpFile, { force: true });
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

export interface PinnedContextEntry {
  key: string;
  label: string;
  content: string;
  pinnedAt: number;
}

export interface ContextBreakdownReport {
  messageCount: number;
  totalChars: number;
  estimatedTokens: number;
  byRole: Record<string, { count: number; chars: number; estimatedTokens: number }>;
  pinnedCount: number;
  pinnedChars: number;
}

export class ContextPinStore {
  private readonly threads = new Map<string, Map<string, PinnedContextEntry>>();

  constructor(private readonly workspaceCwd?: string) {}

  pin(
    threadId: string,
    key: string,
    content: string,
    label?: string,
  ): { ok: true; entry: PinnedContextEntry } | { ok: false; error: string } {
    const cleanKey = key.trim();
    if (!cleanKey || cleanKey.length > 64) {
      return { ok: false, error: "Invalid pin key" };
    }
    const cleanContent = content.trim();
    if (!cleanContent) {
      return { ok: false, error: "Pinned content must not be empty" };
    }
    if (cleanContent.length > MAX_PINNED_CHARS) {
      return { ok: false, error: `Pinned content exceeds ${MAX_PINNED_CHARS} chars` };
    }
    const map = this.threads.get(threadId) ?? new Map<string, PinnedContextEntry>();
    this.threads.set(threadId, map);
    if (!map.has(cleanKey) && map.size >= MAX_PINNED_ITEMS) {
      return { ok: false, error: `Pin capacity reached (max ${MAX_PINNED_ITEMS})` };
    }
    const entry: PinnedContextEntry = {
      key: cleanKey,
      label: (label ?? cleanKey).trim().slice(0, 120),
      content: cleanContent,
      pinnedAt: Date.now(),
    };
    map.set(cleanKey, entry);
    return { ok: true, entry };
  }

  unpin(threadId: string, key: string): boolean {
    const map = this.threads.get(threadId);
    if (!map) return false;
    return map.delete(key.trim());
  }

  list(threadId: string, workspaceCwd?: string): PinnedContextEntry[] {
    const effectiveCwd = workspaceCwd?.trim() || this.workspaceCwd?.trim();
    if (effectiveCwd) {
      return readCanonicalWorkspacePins(effectiveCwd);
    }
    const map = this.threads.get(threadId);
    return map ? [...map.values()].sort((a, b) => a.pinnedAt - b.pinnedAt) : [];
  }

  formatPromptBlock(threadId: string, workspaceCwd?: string): string | null {
    const items = this.list(threadId, workspaceCwd);
    if (items.length === 0) return null;
    const body = items
      .map((i) => (i.content ? `- [${i.key}] (${i.label}): ${i.content}` : `- [${i.key}]`))
      .join("\n");
    return `<pinned_context>\n${body}\n</pinned_context>`;
  }
}

export function createContextPinProcessor(store: ContextPinStore): BrainProcessor {
  return {
    id: "brain-context-pin",
    name: "Protected Context Pin Injection",
    processInputStep(args: ProcessInputStepArgs) {
      const block = store.formatPromptBlock(args.threadId, args.cwd);
      if (!block) return undefined;
      const alreadyPresent = args.messages.some((m) => {
        const c = (m as { content?: unknown }).content;
        return typeof c === "string" && c.includes(block);
      });
      if (alreadyPresent) return undefined;
      const msg: AgentMessage = {
        role: "user",
        content: block,
        timestamp: Date.now(),
      };
      return { messages: [...args.messages, msg] };
    },
  };
}

export function computeContextBreakdown(
  messages: readonly AgentMessage[],
  pinnedEntries: readonly PinnedContextEntry[] = [],
): ContextBreakdownReport {
  const byRole: Record<string, { count: number; chars: number; estimatedTokens: number }> = {};
  let totalChars = 0;

  for (const m of messages) {
    const obj = m as { role?: unknown; content?: unknown };
    const role = typeof obj.role === "string" ? obj.role : "unknown";
    const text =
      typeof obj.content === "string"
        ? obj.content
        : Array.isArray(obj.content)
          ? obj.content.map((p) => (p && typeof p === "object" ? JSON.stringify(p) : String(p))).join("")
          : "";
    const chars = text.length;
    totalChars += chars;
    const tokens = countTextTokens(text);
    const bucket = byRole[role] ?? { count: 0, chars: 0, estimatedTokens: 0 };
    bucket.count += 1;
    bucket.chars += chars;
    bucket.estimatedTokens += tokens;
    byRole[role] = bucket;
  }

  const totalTokens = Object.values(byRole).reduce((acc, b) => acc + b.estimatedTokens, 0);
  const pinnedChars = pinnedEntries.reduce((acc, p) => acc + p.content.length, 0);
  return {
    messageCount: messages.length,
    totalChars,
    estimatedTokens: totalTokens,
    byRole,
    pinnedCount: pinnedEntries.length,
    pinnedChars,
  };
}
