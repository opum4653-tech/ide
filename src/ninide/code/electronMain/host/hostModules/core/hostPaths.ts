/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

import { agentHome, defaultAgentWorkspace, userAgentsHome } from "@ninide/storage";

export function piHome(): string {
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

export function ensurePiSubagentAgentDirs(): void {
  const home = piHome();

  const roots = [userAgentsHome(), join(home, "agents")];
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

ensurePiSubagentAgentDirs();

export function isPathWithin(root: string, candidate: string): boolean {
  const relativePath = relative(resolve(root), resolve(candidate));
  return relativePath === "" || (relativePath !== ".." && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath));
}

export function piSessionDir(cwd: string): string {
  const encoded = resolve(cwd).replace(/^[/\\]/, "").replace(/[\\/:]/g, "-");
  const dir = join(piHome(), "sessions", `--${encoded}--`);
  void ensureSessionsRootSynced();
  return dir;
}

let lastSyncedSessionsRoot: string | null = null;

export async function ensureSessionsRootSynced(): Promise<void> {
  const root = join(piHome(), "sessions");
  if (lastSyncedSessionsRoot === root) return;
  lastSyncedSessionsRoot = root;
  try {
    const { sessionSetRootViaBridge } = await import("../../bridges/agentSessionSearchBridge");
    await sessionSetRootViaBridge(root);
  } catch {
     
  }
}
