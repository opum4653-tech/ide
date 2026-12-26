/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type DiagnosticsSpanId = string;

export interface DiagnosticsPort {
  beginSpan(name: string, metadata?: Record<string, unknown>): DiagnosticsSpanId;
  endSpan(spanId: DiagnosticsSpanId, outcome?: Record<string, unknown>): void;
  record(category: string, event: string, data?: Record<string, unknown>): void;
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

export interface AgentHostDeps {
  diagnostics?: DiagnosticsPort;
  permissions?: PermissionBridgePort;
  continuation?: ContinuationPort;
  config?: ModelConfigPort;
  billing?: BillingPort;
}
