/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ComputerUseHostPort } from "./computerUse";

export type DiagnosticsSpanId = string;

export interface DiagnosticsPort {
  beginSpan(name: string, metadata?: Record<string, unknown>): DiagnosticsSpanId;
  endSpan(spanId: DiagnosticsSpanId, outcome?: Record<string, unknown>): void;
  record(category: string, event: string, data?: Record<string, unknown>): void;
  writeIncident?(kind: string, input: Record<string, unknown>): void;
  recordActivity?(input: { sessionId?: string; eventType?: string; activeTool?: string | null }): void;
}

export interface PermissionBridgePort {
  requestApproval?(input: {
    toolName: string;
    summary: string;
    risk?: "low" | "medium" | "high";
    sessionId?: string;
  }): Promise<boolean>;
}

export interface ContinuationPort {
  markPending(sessionId: string): void;
  clearPending(sessionId: string): void;
}

export interface ModelConfigPort {
  getAutoModeStrategy(): Promise<string | undefined>;
  readDefaults(): Promise<{ model?: string; provider?: string; [key: string]: unknown }>;
}

export interface BillingPort {
  isEnterpriseSignedIn(): boolean;
  getActiveTenantId?(): string | undefined;
  countTextTokens(text: string): number;
  assertRuntimePolicy(action: "model" | "prompt" | "mcp", target?: string): Promise<unknown>;
  assertAiModelCapability(qualifiedModelId: string): Promise<void>;
  reserveCredits(input: {
    model?: string;
    promptTokens: number;
    completionTokens: number;
    idempotencyKey: string;
    reason: string;
  }): Promise<unknown>;
  settleCredits(input: {
    reservationKey: string;
    amount: number;
    model?: string;
    promptTokens: number;
    completionTokens: number;
    reason: string;
  }): Promise<unknown>;
  releaseCredits(reservationKey: string): Promise<unknown>;
  recordRuntimeUsage(totalTokens: number): Promise<unknown>;
}

export interface AuthPortStatus {
  status: string;
  config: { configured: boolean };
  tenantContext: { activeTenantId?: string | null };
  identity?: { subject?: string } | null;
  account?: Record<string, unknown> | null;
}

export interface AuthPort {
  status(): AuthPortStatus;
  getAccessToken(refresh?: boolean): string | null | undefined;
  onStatusChange(listener: (kind: string) => void): () => void;
  getCommercialModelCatalog?(): Promise<unknown>;
}

export interface PlatformHostPort {
  getMainWindow?(): unknown;
  resolveUserDataDir?(): string | null;
  openExternalUrl?(url: string): Promise<void>;
  relaunchApp?(): Promise<void>;
  exitApp?(code?: number): void;
  isWorkerProcess?(): boolean;
  trashItem?(absPath: string): Promise<boolean>;
  getWorkspaceAnalysis?(cwd: string): {
    phase: string;
    projectName: string;
    fileCount: number;
    dirCount: number;
    languages: Array<{ name: string; count: number }>;
  } | undefined;
}

export interface AuditPort {
  record(entry: {
    event: string;
    outcome: "allow" | "deny" | "success" | "failure" | "info";
    source?: "renderer" | "main" | "ipc" | "plugin" | "casdoor";
    subject?: string;
    detail?: Record<string, unknown>;
  }): void;
}

export interface BrowserHostPort {
  dispatchAction(action: string, params: Record<string, unknown>): Promise<Record<string, unknown>>;
  validateNavigationUrl(url: string): { ok: true; url: string } | { ok: false; error: string };
}

export interface CollaborationPort {
  getIdentitySnapshot(): { id?: string; handle?: string; displayName?: string };
  registerPersonalCapabilities?(registry: unknown, cards: unknown[]): void;
  activateNetwork?(): Array<() => void>;
  getRuntime?(): unknown;
  mountRuntime?(ctx: unknown, deps: {
    resources: unknown;
    defaultTaskService: () => unknown;
    createMcpServerAdapterForRuntime: (runtime: unknown, opts: Record<string, unknown>) => { start(t: unknown): Promise<void>; stop(): Promise<void> };
  }): Promise<() => Promise<void> | (() => void)>;
}

export interface LocalServerPort {
  getActiveServer(): unknown;
  getRemoteDispatcher?(state: unknown): unknown;
}

export type { ComputerUseHostPort };

export interface AgentHostDeps {
  diagnostics?: DiagnosticsPort;
  permissions?: PermissionBridgePort;
  continuation?: ContinuationPort;
  config?: ModelConfigPort;
  billing?: BillingPort;
  auth?: AuthPort;
  platform?: PlatformHostPort;
  audit?: AuditPort;
  browser?: BrowserHostPort;
  computerUse?: ComputerUseHostPort;
  collaboration?: CollaborationPort;
  localServer?: LocalServerPort;
}
