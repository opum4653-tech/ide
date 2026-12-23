/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/memory/working-memory-utils.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

import type { ThreadStateEntry, ThreadStateStore } from "@app/storage";
import type { BrainWorkingMemory } from "../../../../../src/app/platform/agent/common/brainTypes";
import { getWorkingMemorySnapshot } from "../../../../../src/app/code/electronMain/host/context/sessionTracker";
import { getWindowCoherenceBus, runWithRevisionCasRetry } from "./windowCoherence";

const WORKING_MEMORY_SLOT = "workingMemory";
const MAX_NOTES = 20;

/** Normalized note fingerprint so restated facts do not pile up in durable notes. */
function noteFingerprint(note: string): string {
  return note
    .toLowerCase()
    .replace(/\s+/gu, " ")
    .replace(/[.,;:!?]+$/u, "")
    .trim();
}
const MAX_EXPLORED = 60;
const MAX_CONTINUITY = 12;

function mergeUniqueBounded(
  base: readonly string[] | undefined,
  incoming: readonly string[] | undefined,
  maxLen: number,
): string[] {
  return [...new Set([...(base ?? []), ...(incoming ?? [])])].slice(-maxLen);
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

function sameRecords(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

export function emptyWorkingMemory(): BrainWorkingMemory {
  return {
    editedFiles: [],
    exploredFiles: [],
    discoveries: [],
    decisions: [],
    completedWork: [],
    recentVerifications: [],
    recentFailures: [],
    notes: [],
  };
}

export class WorkingMemoryManager {
  constructor(private readonly store: ThreadStateStore) {}

  getEntry(threadId: string): ThreadStateEntry<BrainWorkingMemory> | undefined {
    return this.store.getState<BrainWorkingMemory>(threadId, WORKING_MEMORY_SLOT);
  }

  get(threadId: string): BrainWorkingMemory {
    return this.getEntry(threadId)?.value ?? emptyWorkingMemory();
  }

  async update(
    threadId: string,
    patch: Partial<BrainWorkingMemory> & { appendNote?: string },
  ): Promise<BrainWorkingMemory> {
    const saved = await runWithRevisionCasRetry(async () => {
      const existing = this.getEntry(threadId);
      const current = existing?.value ?? emptyWorkingMemory();
      const expectedRevision = existing?.revision ?? 0;

      const notes = [...current.notes];
      if (patch.appendNote?.trim()) {
        const clean = patch.appendNote.trim();
        const fingerprint = noteFingerprint(clean);
        const duplicate = notes.some((note) => noteFingerprint(note) === fingerprint);
        if (!duplicate) notes.push(clean);
        if (notes.length > MAX_NOTES) notes.splice(0, notes.length - MAX_NOTES);
      }

      const mergedFiles = patch.editedFiles
        ? [...new Set([...current.editedFiles, ...patch.editedFiles])].slice(-30)
        : current.editedFiles;
      const mergedExplored = mergeUniqueBounded(current.exploredFiles, patch.exploredFiles, MAX_EXPLORED);
      const mergedDiscoveries = mergeUniqueBounded(current.discoveries, patch.discoveries, MAX_CONTINUITY);
      const mergedDecisions = mergeUniqueBounded(current.decisions, patch.decisions, MAX_CONTINUITY);
      const mergedCompleted = mergeUniqueBounded(current.completedWork, patch.completedWork, MAX_CONTINUITY);

      const next: BrainWorkingMemory = {
        ...(patch.projectOverview !== undefined
          ? { projectOverview: patch.projectOverview }
          : current.projectOverview
            ? { projectOverview: current.projectOverview }
            : {}),
        ...(patch.activeFocus !== undefined
          ? { activeFocus: patch.activeFocus }
          : current.activeFocus
            ? { activeFocus: current.activeFocus }
            : {}),
        editedFiles: mergedFiles,
        ...(mergedExplored.length > 0 ? { exploredFiles: mergedExplored } : {}),
        ...(mergedDiscoveries.length > 0 ? { discoveries: mergedDiscoveries } : {}),
        ...(mergedDecisions.length > 0 ? { decisions: mergedDecisions } : {}),
        ...(mergedCompleted.length > 0 ? { completedWork: mergedCompleted } : {}),
        recentVerifications: patch.recentVerifications ?? current.recentVerifications,
        recentFailures: patch.recentFailures ?? current.recentFailures,
        notes: patch.notes ?? notes,
      };
      return this.store.setState(threadId, WORKING_MEMORY_SLOT, next, expectedRevision);
    });
    getWindowCoherenceBus().publish(threadId, WORKING_MEMORY_SLOT, saved.revision);
    return saved.value;
  }

  async syncFromWorkspaceTracker(threadId: string, cwd: string): Promise<BrainWorkingMemory> {
    const live = getWorkingMemorySnapshot(cwd);
    const current = this.get(threadId);
    const mergedFiles = [...new Set([...current.editedFiles, ...live.editedFiles])].slice(-30);
    const mergedExplored = mergeUniqueBounded(current.exploredFiles, live.exploredFiles, MAX_EXPLORED);
    const mergedDiscoveries = mergeUniqueBounded(current.discoveries, live.discoveries, MAX_CONTINUITY);
    const mergedDecisions = mergeUniqueBounded(current.decisions, live.decisions, MAX_CONTINUITY);
    const mergedCompleted = mergeUniqueBounded(current.completedWork, live.completedWork, MAX_CONTINUITY);
    const nextVerifications = live.verifications.length > 0 ? live.verifications : current.recentVerifications;
    const nextFailures = live.recentFailures.length > 0 ? live.recentFailures : current.recentFailures;
    const nextFocus = live.activeFocus ?? current.activeFocus;

    if (
      sameStringArray(current.editedFiles, mergedFiles) &&
      sameStringArray(current.exploredFiles ?? [], mergedExplored) &&
      sameStringArray(current.discoveries ?? [], mergedDiscoveries) &&
      sameStringArray(current.decisions ?? [], mergedDecisions) &&
      sameStringArray(current.completedWork ?? [], mergedCompleted) &&
      current.activeFocus === nextFocus &&
      sameRecords(current.recentVerifications, nextVerifications) &&
      sameRecords(current.recentFailures, nextFailures)
    ) {
      return current;
    }

    return this.update(threadId, {
      ...(nextFocus !== undefined ? { activeFocus: nextFocus } : {}),
      editedFiles: mergedFiles,
      exploredFiles: mergedExplored,
      discoveries: mergedDiscoveries,
      decisions: mergedDecisions,
      completedWork: mergedCompleted,
      recentVerifications: nextVerifications,
      recentFailures: nextFailures,
    });
  }

  formatForPrompt(threadId: string): string {
    const mem = this.get(threadId);
    const lines: string[] = [];
    if (mem.projectOverview) lines.push(`projectOverview: ${mem.projectOverview}`);
    if (mem.activeFocus) lines.push(`activeFocus: ${mem.activeFocus}`);
    if (mem.editedFiles.length > 0) {
      lines.push(`editedFiles: ${mem.editedFiles.slice(-15).join(", ")}`);
    }
    if (mem.exploredFiles && mem.exploredFiles.length > 0) {
      lines.push(`exploredFiles (avoid re-reading unchanged): ${mem.exploredFiles.slice(-25).join(", ")}`);
    }
    if (mem.discoveries && mem.discoveries.length > 0) {
      lines.push(`discoveries: ${mem.discoveries.slice(-8).join(" | ")}`);
    }
    if (mem.decisions && mem.decisions.length > 0) {
      lines.push(`decisions: ${mem.decisions.slice(-6).join(" | ")}`);
    }
    if (mem.completedWork && mem.completedWork.length > 0) {
      lines.push(`completedWork: ${mem.completedWork.slice(-8).join(" | ")}`);
    }
    if (mem.recentVerifications.length > 0) {
      const last = mem.recentVerifications[mem.recentVerifications.length - 1]!;
      lines.push(`lastVerification: ${last.tool} -> ${last.ok ? "PASS" : "FAIL"}`);
    }
    if (mem.recentFailures.length > 0) {
      const lastErr = mem.recentFailures[mem.recentFailures.length - 1]!;
      lines.push(`recentFailure: ${lastErr.tool}: ${lastErr.summary}`);
    }
    if (mem.notes.length > 0) {
      lines.push("notes:");
      for (const note of mem.notes.slice(-8)) lines.push(`- ${note}`);
    }
    return lines.length > 0 ? `<durableWorkingMemory>\n${lines.join("\n")}\n</durableWorkingMemory>` : "";
  }
}
