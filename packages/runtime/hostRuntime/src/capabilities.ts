/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { HostProcess } from "./hostProcess.ts";

export interface SecretMeta {
  ref: string;
  kind: string;
  backend: string;
  label?: string;
  updatedAt: string;
}

export interface SecretSetResult {
  ref: string;
  backend: string;
  updatedAt: string;
}

export async function callSecretsSet(
  host: HostProcess,
  params: { ref: string; value: string; label?: string; kind?: string },
): Promise<SecretSetResult> {
  return host.call("secrets.set", params);
}

export async function callSecretsGet(host: HostProcess, params: { ref: string }): Promise<{ backend: string; value: string | null }> {
  return host.call("secrets.get", params);
}

export async function callSecretsDelete(host: HostProcess, params: { ref: string }): Promise<{ ok: true }> {
  return host.call("secrets.delete", params);
}

export async function callSecretsList(host: HostProcess): Promise<{ backend: string; secrets: SecretMeta[] }> {
  return host.call("secrets.list");
}

export type PermissionAction = "allow" | "deny" | "ask";
export type PermissionMode = "agent" | "plan" | "debug" | "ask";

export interface PermissionRule {
  action: PermissionAction;
  tool: string;
  pattern?: string;
}

export interface PermissionDecision {
  action: PermissionAction;
  matchedRule?: string;
}

export async function callPermissionsEvaluate(
  host: HostProcess,
  params: { tool: string; pattern?: string },
): Promise<PermissionDecision> {
  return host.call("permissions.evaluate", params);
}

export async function callPermissionsReadRules(host: HostProcess): Promise<PermissionRule[]> {
  return host.call("permissions.readRules");
}

export async function callPermissionsWriteRules(
  host: HostProcess,
  rules: PermissionRule[],
): Promise<{ ok: true; count: number }> {
  return host.call("permissions.writeRules", { rules });
}

export async function callPermissionsReadMode(host: HostProcess): Promise<PermissionMode> {
  return host.call("permissions.readMode");
}

export async function callPermissionsWriteMode(host: HostProcess, mode: PermissionMode): Promise<{ ok: true; mode: PermissionMode }> {
  return host.call("permissions.writeMode", { mode });
}

export interface SearchHit {
  sessionId: string;
  title?: string;
  snippet: string;
  rank: number;
  lineNo: number;
  matchedAt?: string;
}

export interface SearchResult {
  hits: SearchHit[];
  total: number;
}

export interface MessageResult {
  sessionId: string;
  lineNo: number;
  role?: string;
  content: string;
  createdAt?: string;
}

export async function callSessionSearch(
  host: HostProcess,
  params: { query: string; maxResults?: number },
): Promise<SearchResult> {
  return host.call("session.search", params);
}

export async function callSessionMessage(
  host: HostProcess,
  params: { sessionId: string; lineNo: number },
): Promise<MessageResult> {
  return host.call("session.message", params);
}

export async function callSessionSetRoot(
  host: HostProcess,
  params: { sessionsRoot: string },
): Promise<{ ok: true }> {
  return host.call("session.setRoot", params);
}

export interface ResolveResult {
  canonical: string;
  inWorkspace: boolean;
  isDirectory: boolean;
}

export interface CheckResult {
  inWorkspace: boolean;
  isDirectory: boolean;
  isFile: boolean;
  exists: boolean;
  ignored: boolean;
}

export interface IgnoredEntry {
  path: string;
  matchedPattern?: string;
}

export async function callWorkspaceSetRoot(
  host: HostProcess,
  params: { workspaceRoot: string },
): Promise<{ ok: true }> {
  return host.call("workspace.setRoot", params);
}

export async function callWorkspaceResolve(host: HostProcess, params: { path: string }): Promise<ResolveResult> {
  return host.call("workspace.resolve", params);
}

export async function callWorkspaceCheck(host: HostProcess, params: { path: string }): Promise<CheckResult> {
  return host.call("workspace.check", params);
}

export async function callWorkspaceListIgnored(
  host: HostProcess,
  params: { max?: number } = {},
): Promise<IgnoredEntry[]> {
  return host.call("workspace.listIgnored", params);
}

export type AuditKind =
  | "auth"
  | "permission"
  | "folder_trust"
  | "tool"
  | "plugin"
  | "secret"
  | "host"
  | "other";

export type AuditOutcome =
  | "success"
  | "failure"
  | "deny"
  | "info";

export interface AuditEntry {
  id: string;
  at: string;
  event: string;
  outcome: AuditOutcome;
  source: string;
  subject?: string;
  detail: AuditEntryDetail;
  hash: string;
}

export interface AuditEntryDetail {
  kind: AuditKind;
  tenant_id?: string;
  resource?: string;
  reason?: string;
  code?: string;
  provider?: string;
  target?: string;
}

export interface AuditAppendParams {
  kind: string;
  outcome: string;
  action: string;
  subject?: string;
  tenant_id?: string;
  resource?: string;
  reason?: string;
  code?: string;
  provider?: string;
  target?: string;
}

export interface AuditAppendResult {
  id: string;
  at: string;
  payloadHash: string;
}

export async function callAuditAppend(
  host: HostProcess,
  params: AuditAppendParams,
): Promise<AuditAppendResult> {
  return host.call("audit.append", params);
}

export async function callAuditTail(
  host: HostProcess,
  params: { limit?: number } = {},
): Promise<{ entries: AuditEntry[]; rotatedFiles: number }> {
  return host.call("audit.tail", params);
}

export interface ModelRouteCandidate {
  providerId: string;
  modelId: string;
  contextWindow?: number;
  reasoning?: boolean;
  input?: readonly string[];
  cost?: { input?: number; output?: number };
}

export interface ModelRouteRequest {
  prompt: string;
  sessionProviderId?: string;
  contextTokens?: number;
  requiresImages?: boolean;
  candidates: readonly ModelRouteCandidate[];
}

export interface ModelRouteResult {
  providerId: string;
  modelId: string;
  reason: string;
}

export async function callModelRoute(
  host: HostProcess,
  params: ModelRouteRequest,
): Promise<ModelRouteResult> {
  return host.call("model.route", params);
}
