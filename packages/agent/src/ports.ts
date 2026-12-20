/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isAbsolute, normalize, relative, resolve } from "node:path";

export interface WorkspaceReadOptions {
  readonly startLine?: number;
  readonly endLine?: number;
}

export interface WorkspaceCommandOptions {
  readonly cwd?: string;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
}

export interface WorkspaceCommandResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly durationMs?: number;
}

export interface ApprovalPromptRequest {
  readonly id: string;
  readonly action: string;
  readonly target?: string;
  readonly reason: string;
  readonly risk: "low" | "medium" | "high";
}

export type ApprovalPromptDecision = "allowOnce" | "allowSession" | "deny";

export interface WorkspacePort {
  getCwd(): string | undefined;
  readFile(targetPath: string, options?: WorkspaceReadOptions): Promise<string>;
  writeFile(targetPath: string, content: string): Promise<void>;
  listDir?(targetPath?: string): Promise<readonly string[]>;
  exists?(targetPath: string): Promise<boolean>;
}

export interface ExecutionPort {
  runCommand(command: string, options?: WorkspaceCommandOptions): Promise<WorkspaceCommandResult>;
}

export interface InteractionPort {
  requestApproval?(request: ApprovalPromptRequest): Promise<ApprovalPromptDecision>;
  notify?(level: "info" | "warn" | "error", message: string): void;
}

export interface StoragePort {
  load<T = unknown>(scope: string, key: string): Promise<T | undefined>;
  save<T = unknown>(scope: string, key: string, value: T): Promise<void>;
  delete?(scope: string, key: string): Promise<void>;
}

export interface PolicyPort {
  isPathAllowed?(resolvedPath: string): boolean;
  isCommandAllowed?(command: string): boolean;
  scrubText?(text: string): string;
  customSecretPatterns?: readonly RegExp[];
  preserveFullThinkingLevel?: boolean;
}

/**
 * Host-supplied domain rules and tool hints injected from outside the portable engine.
 * Keeps application-specific instructions (e.g. IDE UI rules, ecommerce rules) cleanly separated.
 */
export interface HostAddonPort {
  readonly identityTitle?: string;
  readonly identityRules?: readonly string[];
  readonly extraWorkflowNotes?: readonly string[];
  readonly extraToolNotes?: readonly string[];
  readonly extraSections?: readonly string[];
  readonly toolGuidanceOverrides?: Readonly<Record<string, string>>;
  readonly fileLinkExample?: string;
}

export interface AgentHostPorts {
  readonly workspace: WorkspacePort;
  readonly execution?: ExecutionPort;
  readonly interaction?: InteractionPort;
  readonly storage?: StoragePort;
  readonly policy?: PolicyPort;
  readonly hostAddon?: HostAddonPort;
}

const DEFAULT_SECRET_PATTERNS: readonly RegExp[] = [
  /\b(sk-[A-Za-z0-9_-]{16,})\b/g,
  /\b(sk-ant-[A-Za-z0-9_-]{16,})\b/g,
  /\b(AIza[0-9A-Za-z_-]{24,})\b/g,
  /\b(ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
  /\b(xox[baprs]-[A-Za-z0-9-]{10,})\b/g,
  /\b(AKIA[0-9A-Z]{16})\b/g,
  /(Authorization:\s*Bearer\s+)([^\s"']+)/gi,
  /-----BEGIN [A-Z0-9 ]+ PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]+ PRIVATE KEY-----/g,
];

/**
 * Fail-closed workspace boundary check: resolves target paths and rejects any traversal
 * or escape outside `workspaceRoot`.
 */
export function resolveWorkspacePath(workspaceRoot: string, targetPath: string): string {
  const rootTrimmed = workspaceRoot.trim();
  const targetTrimmed = targetPath.trim();
  if (!rootTrimmed) {
    throw new Error("Workspace root is required to resolve target path.");
  }
  if (!targetTrimmed) {
    throw new Error("Target path must be a non-empty string.");
  }
  if (targetTrimmed.includes("\0")) {
    throw new Error("Invalid null byte in target path.");
  }

  const rootResolved = resolve(rootTrimmed);
  const candidate = isAbsolute(targetTrimmed) ? resolve(targetTrimmed) : resolve(rootResolved, targetTrimmed);
  const rel = normalize(relative(rootResolved, candidate));
  if (rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error(`Path escapes workspace root: ${targetPath}`);
  }
  return candidate;
}

export function scrubSensitiveText(text: string, customPatterns?: readonly RegExp[]): string {
  if (!text) return text;
  let masked = text;
  const patterns = customPatterns?.length ? [...DEFAULT_SECRET_PATTERNS, ...customPatterns] : DEFAULT_SECRET_PATTERNS;
  for (const pattern of patterns) {
    const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
    const re = new RegExp(pattern.source, flags);
    if (pattern.source.startsWith("(Authorization:")) {
      masked = masked.replace(re, "$1[REDACTED]");
    } else {
      masked = masked.replace(re, "[REDACTED_SECRET]");
    }
  }
  return masked;
}

export function createMemoryStoragePort(): StoragePort {
  const store = new Map<string, unknown>();
  const makeKey = (scope: string, key: string) => `${scope}\u0000${key}`;
  return {
    async load<T = unknown>(scope: string, key: string): Promise<T | undefined> {
      return store.get(makeKey(scope, key)) as T | undefined;
    },
    async save<T = unknown>(scope: string, key: string, value: T): Promise<void> {
      store.set(makeKey(scope, key), value);
    },
    async delete(scope: string, key: string): Promise<void> {
      store.delete(makeKey(scope, key));
    },
  };
}
