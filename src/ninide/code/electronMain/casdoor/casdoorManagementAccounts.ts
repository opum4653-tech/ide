/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { casdoorAuth } from "./casdoorAuth";
import { casdoorAudit } from "./casdoorAudit";
import {
  asBoolean,
  asText,
  assertOwnerScope,
  callCasdoorApi,
  MANAGEMENT_TIMEOUT_MS,
  managementOperation,
  requireTenantPermission,
  writeCasdoorApi,
  type CasdoorAdminPayload,
  type CasdoorListQuery,
} from "./casdoorManagementClient";

export interface CasdoorUserInvite {
  owner: string;
  email: string;
  role?: string;
  group?: string;
  hoursValid?: number;
}

export interface CasdoorUserInviteResult {
  owner: string;
  email: string;
  link?: string;
  token?: string;
  expiresAt?: string;
  raw?: Record<string, unknown>;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizeInviteResult(owner: string, email: string, payload: unknown): CasdoorUserInviteResult {
  const value = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const link = asText(value.link) ?? asText(value.url) ?? asText(value.inviteUrl) ?? asText(value.invite_url);
  const token = asText(value.token) ?? asText(value.inviteToken) ?? asText(value.invite_token);
  const expiresAt = asText(value.expiresAt) ?? asText(value.expires_at);
  return { owner, email, link, token, expiresAt, raw: value };
}

export async function inviteCasdoorUser(invite: CasdoorUserInvite): Promise<CasdoorUserInviteResult> {
  requireTenantPermission("tenant.users.write");
  const status = casdoorAuth.status();
  const owner = invite.owner.trim();
  const email = invite.email.trim();
  if (!owner) throw new Error("Casdoor organization identifier cannot be empty");
  if (!email) throw new Error("Invitation email cannot be empty");
  if (!EMAIL_PATTERN.test(email)) throw new Error("Invalid invitation email format");
  assertOwnerScope(owner);
  const payload: Record<string, unknown> = { owner, email };
  if (invite.role && invite.role.trim()) payload.role = invite.role.trim();
  if (invite.group && invite.group.trim()) payload.group = invite.group.trim();
  if (typeof invite.hoursValid === "number" && Number.isFinite(invite.hoursValid) && invite.hoursValid > 0) {
    payload.hoursValid = Math.min(Math.floor(invite.hoursValid), 24 * 30);
  }
  const endpoint = `${status.config.issuer.replace(/\/$/, "")}/api/invite-user`;
  const operation = managementOperation(endpoint);
  const audit = (outcome: "success" | "failure", reason?: string) => {
    void casdoorAudit.record({
      event: "casdoor.management",
      outcome,
      subject: status.identity?.subject,
      tenantId: status.tenantContext.activeTenantId,
      resource: `${operation.resource}/${email}`,
      action: operation.action,
      reason,
    });
  };
  try {
    const token = casdoorAuth.getAccessToken();
    if (!token) throw new Error("Casdoor session is unavailable; sign in or refresh your enterprise session first");
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { accept: "application/json", authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(MANAGEMENT_TIMEOUT_MS),
    });
    const json = (await response.json().catch(() => null)) as CasdoorAdminPayload | null;
    if (!response.ok || !json || json.status === "error") {
      throw new Error(json?.msg || `Casdoor ${endpoint} request failed (${response.status})`);
    }
    const result = sanitizeInviteResult(owner, email, json.data);
    audit("success");
    return result;
  } catch (error) {
    audit("failure", error instanceof Error ? error.message : String(error));
    throw error;
  }
}

export interface CasdoorAccountLinkingOption {
  type?: string;
  provider?: string;
  identifier?: string;
  displayName?: string;
  linkedAt?: string;
  enabled?: boolean;
}

export interface CasdoorAccountLinkingInput {
  owner: string;
  name: string;
  type: string;
  identifier: string;
}

function sanitizeAccountLinkingOption(row: unknown): CasdoorAccountLinkingOption {
  const value = row && typeof row === "object" ? row as Record<string, unknown> : {};
  return {
    type: asText(value.type) ?? asText(value.providerType),
    provider: asText(value.provider) ?? asText(value.name) ?? asText(value.issuer),
    identifier: asText(value.identifier) ?? asText(value.email) ?? asText(value.phone) ?? asText(value.openId) ?? asText(value.unionId),
    displayName: asText(value.displayName) ?? asText(value.label),
    linkedAt: asText(value.linkedTime) ?? asText(value.createdTime) ?? asText(value.updatedTime),
    enabled: asBoolean(value.enabled) ?? asBoolean(value.isEnabled),
  };
}

export async function listCasdoorAccountLinking(owner: string, name: string): Promise<CasdoorAccountLinkingOption[]> {
  requireTenantPermission("tenant.users.read");
  const normalizedOwner = owner.trim();
  const normalizedName = name.trim();
  if (!normalizedOwner || !normalizedName) throw new Error("Casdoor user identifier cannot be empty");
  assertOwnerScope(normalizedOwner);
  const status = casdoorAuth.status();
  const endpoint = `${status.config.issuer.replace(/\/$/, "")}/api/get-account-linking-options`;
  const query: CasdoorListQuery = { owner: normalizedOwner };
  const rows = await callCasdoorApi<unknown>(endpoint, query);
  const target = name ? normalizedName : "";
  const matches = (row: unknown) => {
    const value = row && typeof row === "object" ? row as Record<string, unknown> : {};
    const candidates = [value.name, value.user, value.userName, value.identifier];
    return candidates.some((candidate) => typeof candidate === "string" && candidate.trim() === target);
  };
  const filtered = target ? rows.filter(matches) : rows;
  return filtered.map(sanitizeAccountLinkingOption);
}

export async function unlinkCasdoorAccount(input: CasdoorAccountLinkingInput): Promise<void> {
  requireTenantPermission("tenant.users.write");
  const owner = input.owner.trim();
  const name = input.name.trim();
  const type = input.type.trim();
  const identifier = input.identifier.trim();
  if (!owner || !name || !type || !identifier) throw new Error("Unlink request is missing owner, name, type, or identifier");
  assertOwnerScope(owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer.replace(/\/$/, "")}/api/delete-account-linking-option`, {
    owner,
    name,
    type,
    identifier,
  });
}

export interface CasdoorSessionSummary {
  sessionId?: string;
  owner?: string;
  name?: string;
  application?: string;
  deviceName?: string;
  ip?: string;
  userAgent?: string;
  createdAt?: string;
  expiresAt?: string;
  refreshedAt?: string;
  isOnline?: boolean;
}

export interface CasdoorSessionRevokeInput {
  owner: string;
  name: string;
  sessionId: string;
}

function sanitizeSession(row: unknown): CasdoorSessionSummary {
  const value = row && typeof row === "object" ? row as Record<string, unknown> : {};
  return {
    sessionId: asText(value.sessionId) ?? asText(value.id),
    owner: asText(value.owner),
    name: asText(value.name) ?? asText(value.user),
    application: asText(value.application) ?? asText(value.app),
    deviceName: asText(value.deviceName) ?? asText(value.device),
    ip: asText(value.ip) ?? asText(value.remoteAddr),
    userAgent: asText(value.userAgent),
    createdAt: asText(value.createdTime) ?? asText(value.createdAt),
    expiresAt: asText(value.expireTime) ?? asText(value.expiresAt),
    refreshedAt: asText(value.refreshedTime) ?? asText(value.refreshedAt),
    isOnline: asBoolean(value.isOnline),
  };
}

export async function listCasdoorSessions(owner: string, name: string): Promise<CasdoorSessionSummary[]> {
  requireTenantPermission("tenant.users.read");
  const normalizedOwner = owner.trim();
  const normalizedName = name.trim();
  if (!normalizedOwner) throw new Error("Casdoor organization identifier cannot be empty");
  if (!normalizedName) throw new Error("Casdoor username cannot be empty");
  assertOwnerScope(normalizedOwner);
  const status = casdoorAuth.status();
  const endpoint = `${status.config.issuer.replace(/\/$/, "")}/api/get-sessions`;
  const rows = await callCasdoorApi<unknown>(endpoint, { owner: normalizedOwner, query: normalizedName, pageSize: 200 });
  return rows.filter((row) => {
    const value = row && typeof row === "object" ? row as Record<string, unknown> : {};
    const candidates = [value.name, value.user, value.username];
    return candidates.some((candidate) => typeof candidate === "string" && candidate.trim() === normalizedName);
  }).map(sanitizeSession);
}

export async function deleteCasdoorSession(input: CasdoorSessionRevokeInput): Promise<void> {
  requireTenantPermission("tenant.users.write");
  const owner = input.owner.trim();
  const name = input.name.trim();
  const sessionId = input.sessionId.trim();
  if (!owner || !name || !sessionId) throw new Error("Session revoke request is missing owner, name, or sessionId");
  assertOwnerScope(owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer.replace(/\/$/, "")}/api/delete-session`, { owner, name, sessionId });
}

export interface CasdoorSessionBulkRevokeResult {
  requested: number;
  revoked: number;
  failed: number;
  failures: string[];
}

export async function deleteAllCasdoorSessions(owner: string, name: string): Promise<CasdoorSessionBulkRevokeResult> {
  requireTenantPermission("tenant.users.write");
  const normalizedOwner = owner.trim();
  const normalizedName = name.trim();
  if (!normalizedOwner || !normalizedName) throw new Error("Bulk session revoke request is missing owner or name");
  assertOwnerScope(normalizedOwner);
  const sessions = await listCasdoorSessions(normalizedOwner, normalizedName);
  const result: CasdoorSessionBulkRevokeResult = { requested: sessions.length, revoked: 0, failed: 0, failures: [] };
  for (const session of sessions) {
    if (!session.sessionId) {
      result.failed += 1;
      result.failures.push("Missing sessionId");
      continue;
    }
    try {
      await deleteCasdoorSession({ owner: normalizedOwner, name: normalizedName, sessionId: session.sessionId });
      result.revoked += 1;
    } catch (error) {
      result.failed += 1;
      result.failures.push(`${session.sessionId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  void casdoorAudit.record({
    event: "casdoor.management",
    outcome: result.failed === 0 ? "success" : "failure",
    subject: casdoorAuth.status().identity?.subject,
    tenantId: casdoorAuth.status().tenantContext.activeTenantId,
    resource: "session",
    action: "delete",
    reason: `bulk requested=${result.requested} revoked=${result.revoked} failed=${result.failed}; target=${normalizedOwner}/${normalizedName}`,
  });
  return result;
}

export interface CasdoorTokenIntrospection {
  active: boolean;
  scope?: string;
  clientId?: string;
  username?: string;
  sub?: string;
  tokenType?: string;
  exp?: number;
  iat?: number;
  nbf?: number;
  aud?: string;
  iss?: string;
  jti?: string;
}

export interface CasdoorIntrospectInput {
  token: string;
  tokenTypeHint?: "access_token" | "refresh_token";
}

function sanitizeIntrospection(row: unknown): CasdoorTokenIntrospection {
  const value = row && typeof row === "object" ? row as Record<string, unknown> : {};
  return {
    active: typeof value.active === "boolean" ? value.active : false,
    scope: asText(value.scope),
    clientId: asText(value.client_id) ?? asText(value.clientId),
    username: asText(value.username) ?? asText(value.user),
    sub: asText(value.sub),
    tokenType: asText(value.token_type) ?? asText(value.tokenType),
    exp: typeof value.exp === "number" ? value.exp : undefined,
    iat: typeof value.iat === "number" ? value.iat : undefined,
    nbf: typeof value.nbf === "number" ? value.nbf : undefined,
    aud: asText(value.aud),
    iss: asText(value.iss),
    jti: asText(value.jti),
  };
}

export async function introspectCasdoorToken(input: CasdoorIntrospectInput): Promise<CasdoorTokenIntrospection> {
  requireTenantPermission("tenant.users.read");
  const token = (input.token ?? "").trim();
  if (!token) throw new Error("Introspection requires a non-empty token");
  const status = casdoorAuth.status();
  const endpoint = await casdoorAuth.getIntrospectionEndpoint();
  const callerToken = casdoorAuth.getAccessToken();
  if (!callerToken) throw new Error("Casdoor session is unavailable; sign in or refresh your enterprise session first");
  const body = new URLSearchParams({ token });
  if (input.tokenTypeHint) body.set("token_type_hint", input.tokenTypeHint);
  const response = await fetch(endpoint, {
    method: "POST",
    headers: { accept: "application/json", authorization: `Bearer ${callerToken}`, "content-type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    signal: AbortSignal.timeout(MANAGEMENT_TIMEOUT_MS),
  });
  const json = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok || !json) {
    throw new Error(`Casdoor introspection request failed (${response.status})`);
  }
  await casdoorAudit.record({
    event: "casdoor.management",
    outcome: "success",
    subject: status.identity?.subject,
    tenantId: status.tenantContext.activeTenantId,
    resource: "introspection",
    action: "read",
    reason: input.tokenTypeHint ?? "access_token",
  });
  return sanitizeIntrospection(json);
}
