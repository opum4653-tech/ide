/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getBrainStorage } from "../../brain/runtimeStore";

const STATE_NAMESPACE = "computerUseSession";

export type ComputerUseCheckpointStatus =
  | "running"
  | "paused_requires_reobserve"
  | "paused_user_takeover"
  | "completed"
  | "failed"
  | "cancelled";

export interface ComputerUseCheckpoint {
  taskId: string;
  sessionId: string;
  goal: string;
  stepIndex: number;
  status: ComputerUseCheckpointStatus;
  lastActionKind?: string;
  lastActionReason?: string;
  isLastActionIdempotent: boolean;
  lastScreenHash?: string;
  activeWindowTitle?: string;
  pendingApprovalReason?: string;
  updatedAt: number;
}

const memoryFallbackCheckpoints = new Map<string, ComputerUseCheckpoint>();

export async function saveComputerUseCheckpoint(checkpoint: ComputerUseCheckpoint): Promise<void> {
  memoryFallbackCheckpoints.set(checkpoint.sessionId, checkpoint);
  try {
    const bundle = await getBrainStorage();
    await bundle.threadState.setState(checkpoint.sessionId, STATE_NAMESPACE, checkpoint);
  } catch {
    // Non-fatal in isolated unit tests without SQLite initialized
  }
}

export async function loadComputerUseCheckpoint(sessionId: string): Promise<ComputerUseCheckpoint | null> {
  try {
    const bundle = await getBrainStorage();
    const stored = bundle.threadState.getState<ComputerUseCheckpoint>(sessionId, STATE_NAMESPACE);
    if (stored?.value) {
      memoryFallbackCheckpoints.set(sessionId, stored.value);
      return stored.value;
    }
  } catch {
    // Fall back to in-memory checkpoint
  }
  return memoryFallbackCheckpoints.get(sessionId) ?? null;
}

/**
 * Restart-safe recovery rule (`task.md` §8):
 * any checkpoint left `"running"` across a process restart transitions to `"paused_requires_reobserve"`
 * so non-idempotent UI clicks or submissions are NEVER blindly replayed without re-observing desktop state.
 */
export async function reconcileInterruptedCheckpoint(sessionId: string): Promise<ComputerUseCheckpoint | null> {
  const existing = await loadComputerUseCheckpoint(sessionId);
  if (!existing) return null;
  if (existing.status === "running") {
    const paused: ComputerUseCheckpoint = {
      ...existing,
      status: "paused_requires_reobserve",
      updatedAt: Date.now(),
    };
    await saveComputerUseCheckpoint(paused);
    return paused;
  }
  return existing;
}
