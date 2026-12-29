/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { product } from "@app/product";

export function dataRoot(): string {
  const override = process.env.APP_AGENT_DIR ?? process.env.PI_CODING_AGENT_DIR;
  if (override && override.trim()) {
    return dirname(resolve(override.trim()));
  }
  return join(process.env.PI_HOME ?? homedir(), product.dataFolderName);
}

export function agentHome(): string {
  return (
    process.env.APP_AGENT_DIR ??
    process.env.PI_CODING_AGENT_DIR ??
    join(process.env.PI_HOME ?? homedir(), product.dataFolderName, "runtime")
  );
}

export function agentPath(...segments: string[]): string {
  return join(agentHome(), ...segments);
}

export function vaultDir(): string {
  return join(dataRoot(), "vault");
}

export function aiTrackingDir(): string {
  return join(dataRoot(), "ai-tracking");
}

export function plansDir(): string {
  return join(dataRoot(), "plans");
}

function sanitizeBrainSegment(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "");
  const clipped = cleaned.slice(0, 96);
  return clipped && clipped !== "." && clipped !== ".." ? clipped : "default";
}

export function brainDir(sessionId?: string): string {
  const base = join(dataRoot(), "brain");
  if (!sessionId || !sessionId.trim()) return base;
  return join(base, sanitizeBrainSegment(sessionId.trim()));
}

export function pluginsDir(): string {
  return join(dataRoot(), "plugins");
}

export function extensionsDir(): string {
  return join(dataRoot(), "extensions");
}

export function commandsDir(): string {
  return join(dataRoot(), "commands");
}

export function rulesDir(): string {
  return join(dataRoot(), "rules");
}

export function skillsDir(): string {
  return join(dataRoot(), "skills");
}

export function subagentsDir(): string {
  return join(dataRoot(), "subagents");
}

export function sandboxDir(...segments: string[]): string {
  return join(dataRoot(), "sandbox", ...segments);
}

export function projectsDir(): string {
  return join(dataRoot(), "projects");
}

export function encodeProjectSlug(cwd: string): string {
  return resolve(cwd).replace(/^[/\\]/, "").replace(/[\\/:]/g, "-");
}

export function projectDir(cwd: string, ...segments: string[]): string {
  return join(projectsDir(), encodeProjectSlug(cwd), ...segments);
}

export function defaultAgentWorkspace(): string {
  const override = process.env.APP_DEFAULT_WORKSPACE?.trim();
  return override || join(agentHome(), "workspace");
}

export function userAgentsHome(): string {
  return (
    process.env.APP_USER_AGENTS_DIR
    ?? join(agentHome(), "..", "agents")
  );
}

function safeRealpath(target: string): string {
  const resolved = resolve(target);
  try {
    return realpathSync(resolved);
  } catch {
    return resolved;
  }
}

function isInsideDir(root: string, candidate: string): boolean {
  const normRoot = process.platform === "win32" ? safeRealpath(root).toLowerCase() : safeRealpath(root);
  const normCand = process.platform === "win32" ? safeRealpath(candidate).toLowerCase() : safeRealpath(candidate);
  const rel = relative(normRoot, normCand);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

const PROTECTED_BASENAME_RE =
  /^(auth\.json|models\.json|provider-meta\.json|serverModels\.json|app-harness-token|app-harness-resume-token|server\.json|id_rsa|id_ed25519|id_ecdsa|\.env(?:\..+)?|.*\.(?:pem|key|p12|pfx)|.*\.sqlite(?:-(?:wal|shm))?)$/i;

/**
 * Returns true if `candidate` targets protected credentials, tokens, private keys,
 * or raw SQLite databases inside the application data directory.
 */
export function isProtectedDataPath(candidate: string): boolean {
  if (!candidate || typeof candidate !== "string") return false;
  const resolved = resolve(candidate);
  if (isInsideDir(vaultDir(), resolved)) return true;
  if (!isInsideDir(dataRoot(), resolved)) return false;
  const base = resolved.split(/[\\/]/).pop() ?? "";
  return PROTECTED_BASENAME_RE.test(base);
}

let pinnedByUs = false;

export function pinNinsorAgentDirEnv(): boolean {
  if (process.env.PI_CODING_AGENT_DIR) return false;
  process.env.PI_CODING_AGENT_DIR = agentHome();
  pinnedByUs = true;
  return true;
}

export function isNinsorAgentDirPinnedByUs(): boolean {
  return pinnedByUs;
}

export function resetNinsorAgentDirPinForTests(): void {
  pinnedByUs = false;
}
