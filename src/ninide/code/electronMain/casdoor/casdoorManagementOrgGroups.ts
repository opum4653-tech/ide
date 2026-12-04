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
  MANAGEMENT_TIMEOUT_MS,
  objectId,
  optionalText,
  requireTenantPermission,
  stringList,
  writeCasdoorApi,
  type CasdoorAdminPayload,
  type CasdoorGroupInput,
  type CasdoorOrganizationInput,
  type CasdoorRuleInput,
} from "./casdoorManagementClient";

export interface CasdoorOrganizationBranding {
  owner: string;
  name: string;
  displayName?: string;
  logo?: string;
  websiteUrl?: string;
  favicon?: string;
  defaultApplication?: string;
  disableSignin?: boolean;
}

function sanitizeOrganizationBranding(row: unknown, fallbackOwner: string, fallbackName: string): CasdoorOrganizationBranding {
  const value = row && typeof row === "object" ? row as Record<string, unknown> : {};
  return {
    owner: asText(value.owner) ?? fallbackOwner,
    name: asText(value.name) ?? fallbackName,
    displayName: asText(value.displayName),
    logo: asText(value.logo),
    websiteUrl: asText(value.websiteUrl),
    favicon: asText(value.favicon),
    defaultApplication: asText(value.defaultApplication),
    disableSignin: asBoolean(value.disableSignin),
  };
}

function buildOrganizationPayload(organization: CasdoorOrganizationInput) {
  return {
    owner: organization.owner.trim(),
    name: organization.name.trim(),
    ...(organization.displayName !== undefined ? { displayName: organization.displayName.trim() } : {}),
    ...(organization.websiteUrl !== undefined ? { websiteUrl: organization.websiteUrl.trim() } : {}),
    ...(organization.logo !== undefined ? { logo: organization.logo.trim() } : {}),
    ...(organization.favicon !== undefined ? { favicon: organization.favicon.trim() } : {}),
    ...(organization.defaultApplication !== undefined ? { defaultApplication: organization.defaultApplication.trim() } : {}),
    ...(organization.disableSignin !== undefined ? { disableSignin: organization.disableSignin } : {}),
  };
}

export async function saveCasdoorOrganization(organization: CasdoorOrganizationInput): Promise<void> {
  requireTenantPermission("tenant.organizations.write");
  const payload = buildOrganizationPayload(organization);
  objectId(payload.owner, payload.name);
  assertOwnerScope(payload.owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/add-organization`, payload);
}

export async function updateCasdoorOrganization(organization: CasdoorOrganizationInput): Promise<void> {
  requireTenantPermission("tenant.organizations.write");
  const payload = buildOrganizationPayload(organization);
  const id = objectId(payload.owner, payload.name);
  assertOwnerScope(payload.owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/update-organization?id=${id}`, payload);
}

export async function deleteCasdoorOrganization(owner: string, name: string): Promise<void> {
  requireTenantPermission("tenant.organizations.write");
  objectId(owner, name);
  if (name.trim() === "built-in") throw new Error("Cannot delete the built-in Casdoor organization");
  assertOwnerScope(owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/delete-organization`, { owner: owner.trim(), name: name.trim() });
}

export async function getCasdoorOrganization(owner: string, name: string): Promise<CasdoorOrganizationBranding> {
  requireTenantPermission("tenant.organizations.read");
  const normalizedOwner = owner.trim();
  const normalizedName = name.trim();
  if (!normalizedOwner || !normalizedName) throw new Error("Casdoor organization identifier cannot be empty");
  assertOwnerScope(normalizedOwner);
  const id = objectId(normalizedOwner, normalizedName);
  const status = casdoorAuth.status();
  const endpoint = `${status.config.issuer.replace(/\/$/, "")}/api/get-organization?id=${encodeURIComponent(id)}`;
  const token = casdoorAuth.getAccessToken();
  if (!token) throw new Error("Casdoor session is unavailable; sign in or refresh your enterprise session first");
  const response = await fetch(endpoint, {
    method: "GET",
    headers: { accept: "application/json", authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(MANAGEMENT_TIMEOUT_MS),
  });
  const json = (await response.json().catch(() => null)) as CasdoorAdminPayload | null;
  if (!response.ok || !json || json.status === "error") {
    throw new Error(json?.msg || `Casdoor ${endpoint} request failed (${response.status})`);
  }
  void casdoorAudit.record({
    event: "casdoor.management",
    outcome: "success",
    subject: status.identity?.subject,
    tenantId: status.tenantContext.activeTenantId,
    resource: "organization",
    action: "read",
    reason: `target=${id}`,
  });
  return sanitizeOrganizationBranding(json.data, normalizedOwner, normalizedName);
}

function buildGroupPayload(group: CasdoorGroupInput) {
  return {
    owner: group.owner.trim(),
    name: group.name.trim(),
    ...(group.displayName !== undefined ? { displayName: group.displayName.trim() } : {}),
    ...(group.manager !== undefined ? { manager: group.manager.trim() } : {}),
    ...(group.contactEmail !== undefined ? { contactEmail: group.contactEmail.trim() } : {}),
    ...(group.type !== undefined ? { type: group.type.trim() } : {}),
    ...(group.parentId !== undefined ? { parentId: group.parentId.trim() } : {}),
    ...(group.isEnabled !== undefined ? { isEnabled: group.isEnabled } : {}),
    ...(group.users !== undefined ? { users: stringList(group.users) } : {}),
  };
}

export async function saveCasdoorGroup(group: CasdoorGroupInput): Promise<void> {
  requireTenantPermission("tenant.groups.write");
  const payload = buildGroupPayload(group);
  objectId(payload.owner, payload.name);
  assertOwnerScope(payload.owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/add-group`, payload);
}

export async function updateCasdoorGroup(group: CasdoorGroupInput): Promise<void> {
  requireTenantPermission("tenant.groups.write");
  const payload = buildGroupPayload(group);
  const id = objectId(payload.owner, payload.name);
  assertOwnerScope(payload.owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/update-group?id=${id}`, payload);
}

export async function deleteCasdoorGroup(owner: string, name: string): Promise<void> {
  requireTenantPermission("tenant.groups.write");
  objectId(owner, name);
  if (owner.trim() === "built-in") throw new Error("Cannot delete built-in Casdoor groups from NinIDE");
  assertOwnerScope(owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/delete-group`, { owner: owner.trim(), name: name.trim() });
}

function buildRulePayload(rule: CasdoorRuleInput) {
  return {
    owner: rule.owner.trim(),
    name: rule.name.trim(),
    type: rule.type.trim(),
    ...(rule.expressions !== undefined ? {
      expressions: rule.expressions.map((expression) => ({
        name: optionalText(expression.name),
        operator: optionalText(expression.operator),
        value: expression.value.trim(),
      })),
    } : {}),
    ...(rule.action !== undefined ? { action: rule.action.trim() } : {}),
    ...(rule.statusCode !== undefined ? { statusCode: rule.statusCode } : {}),
    ...(rule.reason !== undefined ? { reason: rule.reason.trim() } : {}),
    ...(rule.isVerbose !== undefined ? { isVerbose: rule.isVerbose } : {}),
  };
}

export async function saveCasdoorRule(rule: CasdoorRuleInput): Promise<void> {
  requireTenantPermission("tenant.rules.write");
  const payload = buildRulePayload(rule);
  objectId(payload.owner, payload.name);
  assertOwnerScope(payload.owner);
  if (!payload.type) throw new Error("Casdoor rule type cannot be empty");
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/add-rule`, payload);
}

export async function updateCasdoorRule(rule: CasdoorRuleInput): Promise<void> {
  requireTenantPermission("tenant.rules.write");
  const payload = buildRulePayload(rule);
  const id = objectId(payload.owner, payload.name);
  assertOwnerScope(payload.owner);
  if (!payload.type) throw new Error("Casdoor rule type cannot be empty");
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/update-rule?id=${id}`, payload);
}

export async function deleteCasdoorRule(owner: string, name: string): Promise<void> {
  requireTenantPermission("tenant.rules.write");
  objectId(owner, name);
  if (owner.trim() === "admin" || owner.trim() === "built-in") {
    throw new Error("Cannot delete global Casdoor rules from NinIDE");
  }
  assertOwnerScope(owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/delete-rule`, { owner: owner.trim(), name: name.trim() });
}
