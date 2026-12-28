/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

import { agentHome, brainDir, defaultAgentWorkspace, projectDir, userAgentsHome } from "@app/storage";

export function ninsorAgentHome(): string {
  return agentHome();
}

export function defaultAgentWorkspaceDir(): string {
  const dir = defaultAgentWorkspace();
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    // non-fatal if read-only fs in test
  }
  return dir;
}

export function ensureNinsorSubagentAgentDirs(): void {
  const roots = [userAgentsHome()];
  const delim = (typeof process !== "undefined" && process.platform === "win32") ? ";" : ":";
  const existing = process.env.PI_SUBAGENT_EXTRA_AGENT_DIRS ?? "";
  const parts = existing.split(delim).map((value) => value.trim()).filter(Boolean);
  let changed = false;
  for (const root of roots) {
    if (parts.includes(root)) continue;
    parts.push(root);
    changed = true;
  }
  if (changed) process.env.PI_SUBAGENT_EXTRA_AGENT_DIRS = parts.join(delim);
}

ensureNinsorSubagentAgentDirs();

export function isPathWithin(root: string, candidate: string): boolean {
  const relativePath = relative(resolve(root), resolve(candidate));
  return relativePath === "" || (relativePath !== ".." && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath));
}

export function ninsorAgentSessionDir(cwd: string): string {
  const dir = projectDir(cwd, "agent-transcripts");
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    // non-fatal if read-only fs in test
  }
  return dir;
}

export function sessionBrainDir(sessionId?: string): string {
  const dir = brainDir(sessionId);
  try {
    mkdirSync(dir, { recursive: true });
  } catch {
    // non-fatal if read-only fs in test
  }
  return dir;
}
