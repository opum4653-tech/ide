/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { agentHome } from "@app/storage";

const SAFE_SESSION_SEGMENT_RE = /^[A-Za-z0-9._-]{1,80}$/;

function sanitizeSessionSegment(sessionId?: string): string {
  const trimmed = (sessionId ?? "").trim();
  if (trimmed && SAFE_SESSION_SEGMENT_RE.test(trimmed) && !trimmed.includes("..")) {
    return trimmed;
  }
  return "default";
}

/**
 * Returns the root directory for autonomous agent analysis/repro scratch scripts
 * inside `agentHome()`, keeping the workspace git working tree clean.
 */
export function getAgentScratchRoot(): string {
  return join(agentHome(), "scratch");
}

/**
 * Resolves and ensures the per-session scratch workspace directory exists.
 */
export function ensureSessionScratchDir(sessionId?: string): string {
  const dir = join(getAgentScratchRoot(), sanitizeSessionSegment(sessionId));
  mkdirSync(dir, { recursive: true });
  return dir;
}

/**
 * Removes a session's temporary scratch directory when the session terminates or resets.
 */
export function cleanupSessionScratchDir(sessionId?: string): void {
  const safe = sanitizeSessionSegment(sessionId);
  if (safe === "default") return;
  try {
    rmSync(join(getAgentScratchRoot(), safe), { recursive: true, force: true });
  } catch {
    // Ignore transient cleanup lock errors on Windows.
  }
}
