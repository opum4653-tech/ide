/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { casdoorAuth } from "./casdoorAuth";
import { casdoorAudit } from "./casdoorAudit";
import type { CasdoorTenantPermission } from "@ninide/auth-casdoor";

export const MANAGEMENT_TIMEOUT_MS = 15_000;

export interface CasdoorListQuery {
  owner?: string;
  page?: number;
  pageSize?: number;
  query?: string;
}

export interface CasdoorUserPatch {
  owner: string;
  name: string;
  displayName?: string;
  email?: string;
  phone?: string;
  isForbidden?: boolean;
  groups?: string[];
}

export interface CasdoorUserInput extends CasdoorUserPatch {
  type?: string;
}

export interface CasdoorRoleInput {
  owner: string;
  name: string;
  displayName?: string;
  description?: string;
  users?: string[];
  groups?: string[];
  roles?: string[];
  isEnabled?: boolean;
}

export interface CasdoorPermissionInput {
  owner: string;
  name: string;
  displayName?: string;
  description?: string;
  users?: string[];
  groups?: string[];
  roles?: string[];
  model?: string;
  resourceType?: string;
  resources?: string[];
  actions?: string[];
  effect?: string;
  isEnabled?: boolean;
}

export interface CasdoorOrganizationInput {
  owner: string;
  name: string;
  displayName?: string;
  websiteUrl?: string;
  logo?: string;
  favicon?: string;
  defaultApplication?: string;
  disableSignin?: boolean;
}

export interface CasdoorGroupInput {
  owner: string;
  name: string;
  displayName?: string;
  manager?: string;
  contactEmail?: string;
  type?: string;
  parentId?: string;
  isEnabled?: boolean;
  users?: string[];
}

export interface CasdoorRuleExpression {
  name?: string;
  operator?: string;
  value: string;
}

export interface CasdoorRuleInput {
  owner: string;
  name: string;
  type: string;
  expressions?: CasdoorRuleExpression[];
  action?: string;
  statusCode?: number;
  reason?: string;
  isVerbose?: boolean;
}

export interface CasdoorRuleSummary {
  owner: string;
  name: string;
  createdTime?: string;
  updatedTime?: string;
  type?: string;
  expressions?: string;
  action?: string;
  statusCode?: number;
  reason?: string;
}

export interface CasdoorUserSummary {
  owner: string;
  name: string;
  displayName?: string;
  email?: string;
  phone?: string;
  isAdmin?: boolean;
  isForbidden?: boolean;
  createdTime?: string;
  groups?: string[];
}

export interface CasdoorOrganizationSummary {
  owner: string;
  name: string;
  displayName?: string;
  websiteUrl?: string;
  createdTime?: string;
  disableSignin?: boolean;
}

export interface CasdoorRoleSummary {
  owner: string;
  name: string;
  displayName?: string;
  isEnabled?: boolean;
  createdTime?: string;
  subUsers?: string[];
  subRoles?: string[];
  users?: string[];
  groups?: string[];
  roles?: string[];
}

export interface CasdoorPermissionSummary {
  owner: string;
  name: string;
  displayName?: string;
  resourceType?: string;
  resources?: string[];
  actions?: string[];
  effect?: string;
  isEnabled?: boolean;
  model?: string;
  createdTime?: string;
  users?: string[];
  groups?: string[];
  roles?: string[];
}

export interface CasdoorGroupSummary {
  owner: string;
  name: string;
  displayName?: string;
  createdTime?: string;
  parent?: string;
  users?: string[];
  isEnabled?: boolean;
}

export interface CasdoorAdminPayload {
  status?: string;
  msg?: string;
  data?: unknown;
  data2?: unknown[];
}

export type FetchKind = "users" | "organizations" | "roles" | "permissions" | "rules" | "groups";

export function asText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

export function asBoolean(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

export function asStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === "string");
}

export function managementOperation(endpoint: string): { resource: string; action: "create" | "update" | "delete" | "read" | "write" } {
  try {
    const operation = new URL(endpoint).pathname.match(/\/api\/(add|invite|update|delete|get)-([a-z-]+)$/i);
    if (!operation) return { resource: "casdoor", action: "write" };
    const action = operation[1].toLowerCase();
    const resource = operation[2].toLowerCase().replace(/s$/, "");
    return {
      resource,
      action: action === "add" || action === "invite" ? "create" : action === "get" ? "read" : action as "update" | "delete",
    };
  } catch {
    return { resource: "casdoor", action: "write" };
  }
}

export async function callCasdoorApi<T>(endpoint: string, query: CasdoorListQuery): Promise<T[]> {
  const status = casdoorAuth.status();
  const operation = managementOperation(endpoint);
  const audit = (outcome: "success" | "failure", reason?: string) => {
    void casdoorAudit.record({
      event: "casdoor.management",
      outcome,
      subject: status.identity?.subject,
      tenantId: status.tenantContext.activeTenantId,
      resource: operation.resource,
      action: operation.action,
      reason,
    });
  };
  try {
    const token = casdoorAuth.getAccessToken();
    if (!token) throw new Error("Casdoor session is unavailable; sign in or refresh your enterprise session first");
    const params = new URLSearchParams({
      p: String(Math.max(1, query.page ?? 1)),
      pageSize: String(Math.max(1, Math.min(200, query.pageSize ?? 50))),
    });
    if (query.owner) params.set("owner", query.owner);
    if (query.query) {
      params.set("field", "name");
      params.set("value", query.query);
    }
    const response = await fetch(`${endpoint}?${params.toString()}`, {
      method: "GET",
      headers: { accept: "application/json", authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(MANAGEMENT_TIMEOUT_MS),
    });
    const json = (await response.json().catch(() => null)) as CasdoorAdminPayload | null;
    if (!response.ok || !json || json.status === "error") {
      throw new Error(json?.msg || `Casdoor ${endpoint} request failed (${response.status})`);
    }
    const list = Array.isArray(json.data2) ? json.data2 : Array.isArray(json.data) ? (json.data as T[]) : [];
    audit("success");
    return list as T[];
  } catch (error) {
    audit("failure", error instanceof Error ? error.message : String(error));
    throw error;
  }
}

export async function writeCasdoorApi(endpoint: string, payload: Record<string, unknown>): Promise<void> {
  const status = casdoorAuth.status();
  const operation = managementOperation(endpoint);
  const audit = (outcome: "success" | "failure", reason?: string) => {
    void casdoorAudit.record({
      event: "casdoor.management",
      outcome,
      subject: status.identity?.subject,
      tenantId: status.tenantContext.activeTenantId,
      resource: operation.resource,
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
    const session = await casdoorAuth.revalidateCurrentSession();
    if (session.status !== "signed_in") throw new Error("CASDOOR_SESSION_INVALIDATED: Casdoor session became invalid after management change");
    audit("success");
  } catch (error) {
    audit("failure", error instanceof Error ? error.message : String(error));
    throw error;
  }
}

export function endpointFor(kind: FetchKind, issuer: string): string {
  return `${issuer.replace(/\/$/, "")}/api/get-${kind}`;
}

export function requireTenantPermission(permission: CasdoorTenantPermission): void {
  if (!casdoorAuth.status().config.configured) throw new Error("Invalid Casdoor configuration; complete enterprise identity setup first");
  casdoorAuth.assertAuthorized({ permission }, `Current tenant lacks ${permission} permission`);
}

function ownerScopes(): Set<string> {
  const status = casdoorAuth.status();
  const identity = status.identity;
  const values = [status.tenantContext.activeTenantId, identity?.owner, identity?.organization];
  return new Set(values.flatMap((value) => {
    if (!value) return [];
    const normalized = value.trim();
    const slash = normalized.indexOf("/");
    return slash > 0 ? [normalized.slice(0, slash), normalized] : [normalized];
  }));
}

export function assertOwnerScope(owner: string): void {
  const normalizedOwner = owner.trim();
  if (!normalizedOwner || normalizedOwner.includes("/")) throw new Error("Invalid Casdoor organization identifier");
  const identity = casdoorAuth.status().identity;
  if (identity?.isAdmin) return;
  if (normalizedOwner === "built-in") throw new Error("Non-super-administrators cannot manage the built-in Casdoor organization");
  if (!ownerScopes().has(normalizedOwner)) throw new Error("Current account cannot manage Casdoor organizations outside the active tenant");
}

export function scopedListQuery(query: CasdoorListQuery): CasdoorListQuery {
  if (casdoorAuth.status().identity?.isAdmin) return query;
  const owner = query.owner?.trim() || casdoorAuth.status().tenantContext.activeTenantId;
  if (!owner) throw new Error("Current account has no manageable Casdoor organization");
  assertOwnerScope(owner);
  return { ...query, owner };
}

export function objectId(owner: string, name: string): string {
  const normalizedOwner = owner.trim();
  const normalizedName = name.trim();
  if (!normalizedOwner || !normalizedName || normalizedOwner.includes("/") || normalizedName.includes("/")) {
    throw new Error("Invalid Casdoor object identifier");
  }
  return `${encodeURIComponent(normalizedOwner)}/${encodeURIComponent(normalizedName)}`;
}

export function stringList(values: string[] | undefined): string[] | undefined {
  if (values === undefined) return undefined;
  return values.map((value) => value.trim()).filter(Boolean);
}

export function optionalText(value: string | undefined): string | undefined {
  return value === undefined ? undefined : value.trim();
}
