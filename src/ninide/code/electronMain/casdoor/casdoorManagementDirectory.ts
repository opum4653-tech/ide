/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { casdoorAuth } from "./casdoorAuth";
import {
  asBoolean,
  asStringList,
  asText,
  assertOwnerScope,
  callCasdoorApi,
  endpointFor,
  objectId,
  requireTenantPermission,
  scopedListQuery,
  stringList,
  writeCasdoorApi,
  type CasdoorGroupSummary,
  type CasdoorListQuery,
  type CasdoorOrganizationSummary,
  type CasdoorPermissionInput,
  type CasdoorPermissionSummary,
  type CasdoorRoleInput,
  type CasdoorRoleSummary,
  type CasdoorRuleSummary,
  type CasdoorUserInput,
  type CasdoorUserPatch,
  type CasdoorUserSummary,
} from "./casdoorManagementClient";

function sanitizeUser(row: unknown): CasdoorUserSummary {
  const value = row && typeof row === "object" ? row as Record<string, unknown> : {};
  return { owner: asText(value.owner) ?? "", name: asText(value.name) ?? "", displayName: asText(value.displayName), email: asText(value.email), phone: asText(value.phone), isAdmin: asBoolean(value.isAdmin), isForbidden: asBoolean(value.isForbidden), createdTime: asText(value.createdTime), groups: asStringList(value.groups) };
}

function sanitizeOrganization(row: unknown): CasdoorOrganizationSummary {
  const value = row && typeof row === "object" ? row as Record<string, unknown> : {};
  return { owner: asText(value.owner) ?? "", name: asText(value.name) ?? "", displayName: asText(value.displayName), websiteUrl: asText(value.websiteUrl), createdTime: asText(value.createdTime), disableSignin: asBoolean(value.disableSignin) };
}

function sanitizeRole(row: unknown): CasdoorRoleSummary {
  const value = row && typeof row === "object" ? row as Record<string, unknown> : {};
  return { owner: asText(value.owner) ?? "", name: asText(value.name) ?? "", displayName: asText(value.displayName), isEnabled: asBoolean(value.isEnabled), createdTime: asText(value.createdTime), subUsers: asStringList(value.subUsers), subRoles: asStringList(value.subRoles), users: asStringList(value.users), groups: asStringList(value.groups), roles: asStringList(value.roles) };
}

function sanitizePermission(row: unknown): CasdoorPermissionSummary {
  const value = row && typeof row === "object" ? row as Record<string, unknown> : {};
  return { owner: asText(value.owner) ?? "", name: asText(value.name) ?? "", displayName: asText(value.displayName), resourceType: asText(value.resourceType), resources: asStringList(value.resources), actions: asStringList(value.actions), effect: asText(value.effect), isEnabled: asBoolean(value.isEnabled), model: asText(value.model), roles: asStringList(value.roles), users: asStringList(value.users), groups: asStringList(value.groups), createdTime: asText(value.createdTime) };
}

function sanitizeGroup(row: unknown): CasdoorGroupSummary {
  const value = row && typeof row === "object" ? row as Record<string, unknown> : {};
  return { owner: asText(value.owner) ?? "", name: asText(value.name) ?? "", displayName: asText(value.displayName), createdTime: asText(value.createdTime), parent: asText(value.parent), users: asStringList(value.users), isEnabled: asBoolean(value.isEnabled) };
}

function sanitizeRule(row: unknown, fallbackOwner = ""): CasdoorRuleSummary {
  const value = row && typeof row === "object" ? row as Record<string, unknown> : {};
  return { owner: asText(value.owner) ?? fallbackOwner, name: asText(value.name) ?? "", createdTime: asText(value.createdTime), updatedTime: asText(value.updatedTime), type: asText(value.type), expressions: asText(value.text) ?? asText(value.expressions), action: asText(value.action), statusCode: typeof value.statusCode === "number" ? value.statusCode : undefined, reason: asText(value.reason) };
}

export async function listCasdoorUsers(query: CasdoorListQuery = {}): Promise<CasdoorUserSummary[]> {
  requireTenantPermission("tenant.users.read");
  const issuer = casdoorAuth.status().config.issuer;
  return (await callCasdoorApi<unknown>(endpointFor("users", issuer), scopedListQuery(query))).map(sanitizeUser);
}

export async function listCasdoorOrganizations(query: CasdoorListQuery = {}): Promise<CasdoorOrganizationSummary[]> {
  requireTenantPermission("tenant.organizations.read");
  const issuer = casdoorAuth.status().config.issuer;
  return (await callCasdoorApi<unknown>(endpointFor("organizations", issuer), scopedListQuery(query))).map(sanitizeOrganization);
}

export async function listCasdoorRoles(query: CasdoorListQuery = {}): Promise<CasdoorRoleSummary[]> {
  requireTenantPermission("tenant.roles.read");
  const issuer = casdoorAuth.status().config.issuer;
  return (await callCasdoorApi<unknown>(endpointFor("roles", issuer), scopedListQuery(query))).map(sanitizeRole);
}

export async function listCasdoorPermissions(query: CasdoorListQuery = {}): Promise<CasdoorPermissionSummary[]> {
  requireTenantPermission("tenant.permissions.read");
  const issuer = casdoorAuth.status().config.issuer;
  return (await callCasdoorApi<unknown>(endpointFor("permissions", issuer), scopedListQuery(query))).map(sanitizePermission);
}

export async function listCasdoorGroups(query: CasdoorListQuery = {}): Promise<CasdoorGroupSummary[]> {
  requireTenantPermission("tenant.groups.read");
  const issuer = casdoorAuth.status().config.issuer;
  return (await callCasdoorApi<unknown>(endpointFor("groups", issuer), scopedListQuery(query))).map(sanitizeGroup);
}

export async function listCasdoorRules(query: CasdoorListQuery = {}): Promise<CasdoorRuleSummary[]> {
  requireTenantPermission("tenant.rules.read");
  const issuer = casdoorAuth.status().config.issuer;
  const scopedQuery = scopedListQuery(query);
  const rules = await callCasdoorApi<Record<string, unknown>>(endpointFor("rules", issuer), scopedQuery);
  return rules.map((row) => sanitizeRule(row, scopedQuery.owner ?? ""));
}

function assertMutableUser(owner: string, name: string, isForbidden: boolean | undefined): void {
  objectId(owner, name);
  if (isForbidden && owner.trim() === "built-in" && name.trim() === "admin") {
    throw new Error("Cannot disable the built-in Casdoor admin");
  }
}

function assertDeletableUser(owner: string, name: string): void {
  objectId(owner, name);
  if (owner.trim() === "built-in" && name.trim() === "admin") {
    throw new Error("Cannot delete the built-in Casdoor admin");
  }
}

function assertDeletableObject(owner: string, name: string, kind: "role" | "permission"): void {
  objectId(owner, name);
  const normalizedOwner = owner.trim();
  const normalizedName = name.trim();
  const protectedNames = kind === "role"
    ? new Set(["admin", "administrator", "super_admin", "role-built-in"])
    : new Set(["permission-built-in"]);
  if (normalizedOwner === "built-in" && protectedNames.has(normalizedName)) {
    throw new Error(`Cannot delete built-in Casdoor ${kind}`);
  }
}

export async function updateCasdoorUser(patch: CasdoorUserPatch): Promise<void> {
  requireTenantPermission("tenant.users.write");
  assertMutableUser(patch.owner, patch.name, patch.isForbidden);
  assertOwnerScope(patch.owner);
  const id = objectId(patch.owner, patch.name);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/update-user?id=${id}`, {
    owner: patch.owner.trim(),
    name: patch.name.trim(),
    ...(patch.displayName !== undefined ? { displayName: patch.displayName.trim() } : {}),
    ...(patch.email !== undefined ? { email: patch.email.trim() } : {}),
    ...(patch.phone !== undefined ? { phone: patch.phone.trim() } : {}),
    ...(patch.isForbidden !== undefined ? { isForbidden: patch.isForbidden } : {}),
    ...(patch.groups !== undefined ? { groups: stringList(patch.groups) } : {}),
  });
}

export async function saveCasdoorUser(user: CasdoorUserInput): Promise<void> {
  requireTenantPermission("tenant.users.write");
  const payload = {
    owner: user.owner.trim(),
    name: user.name.trim(),
    ...(user.type !== undefined ? { type: user.type.trim() } : {}),
    ...(user.displayName !== undefined ? { displayName: user.displayName.trim() } : {}),
    ...(user.email !== undefined ? { email: user.email.trim() } : {}),
    ...(user.phone !== undefined ? { phone: user.phone.trim() } : {}),
    ...(user.groups !== undefined ? { groups: stringList(user.groups) } : {}),
  };
  objectId(payload.owner, payload.name);
  assertOwnerScope(payload.owner);
  if (!payload.displayName && !payload.email && !payload.phone) throw new Error("New user requires at least a displayName, email, or phone number");
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/add-user`, payload);
}

export async function deleteCasdoorUser(owner: string, name: string): Promise<void> {
  requireTenantPermission("tenant.users.write");
  assertDeletableUser(owner, name);
  assertOwnerScope(owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/delete-user`, { owner: owner.trim(), name: name.trim() });
}

function buildRolePayload(role: CasdoorRoleInput) {
  return {
    owner: role.owner.trim(),
    name: role.name.trim(),
    ...(role.displayName !== undefined ? { displayName: role.displayName.trim() } : {}),
    ...(role.description !== undefined ? { description: role.description.trim() } : {}),
    ...(role.users !== undefined ? { users: stringList(role.users) } : {}),
    ...(role.groups !== undefined ? { groups: stringList(role.groups) } : {}),
    ...(role.roles !== undefined ? { roles: stringList(role.roles) } : {}),
    ...(role.isEnabled !== undefined ? { isEnabled: role.isEnabled } : {}),
  };
}

export async function saveCasdoorRole(role: CasdoorRoleInput): Promise<void> {
  requireTenantPermission("tenant.roles.write");
  const payload = buildRolePayload(role);
  objectId(payload.owner, payload.name);
  assertOwnerScope(payload.owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/add-role`, payload);
}

export async function updateCasdoorRole(role: CasdoorRoleInput): Promise<void> {
  requireTenantPermission("tenant.roles.write");
  const payload = buildRolePayload(role);
  const id = objectId(payload.owner, payload.name);
  assertOwnerScope(payload.owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/update-role?id=${id}`, payload);
}

export async function deleteCasdoorRole(owner: string, name: string): Promise<void> {
  requireTenantPermission("tenant.roles.write");
  assertDeletableObject(owner, name, "role");
  assertOwnerScope(owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/delete-role`, { owner: owner.trim(), name: name.trim() });
}

function buildPermissionPayload(permission: CasdoorPermissionInput) {
  return {
    owner: permission.owner.trim(),
    name: permission.name.trim(),
    ...(permission.displayName !== undefined ? { displayName: permission.displayName.trim() } : {}),
    ...(permission.description !== undefined ? { description: permission.description.trim() } : {}),
    ...(permission.users !== undefined ? { users: stringList(permission.users) } : {}),
    ...(permission.groups !== undefined ? { groups: stringList(permission.groups) } : {}),
    ...(permission.roles !== undefined ? { roles: stringList(permission.roles) } : {}),
    ...(permission.model !== undefined ? { model: permission.model.trim() } : {}),
    ...(permission.resourceType !== undefined ? { resourceType: permission.resourceType.trim() } : {}),
    ...(permission.resources !== undefined ? { resources: stringList(permission.resources) } : {}),
    ...(permission.actions !== undefined ? { actions: stringList(permission.actions) } : {}),
    ...(permission.effect !== undefined ? { effect: permission.effect.trim() } : {}),
    ...(permission.isEnabled !== undefined ? { isEnabled: permission.isEnabled } : {}),
  };
}

export async function saveCasdoorPermission(permission: CasdoorPermissionInput): Promise<void> {
  requireTenantPermission("tenant.permissions.write");
  const payload = buildPermissionPayload(permission);
  objectId(payload.owner, payload.name);
  assertOwnerScope(payload.owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/add-permission`, payload);
}

export async function updateCasdoorPermission(permission: CasdoorPermissionInput): Promise<void> {
  requireTenantPermission("tenant.permissions.write");
  const payload = buildPermissionPayload(permission);
  const id = objectId(payload.owner, payload.name);
  assertOwnerScope(payload.owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/update-permission?id=${id}`, payload);
}

export async function deleteCasdoorPermission(owner: string, name: string): Promise<void> {
  requireTenantPermission("tenant.permissions.write");
  assertDeletableObject(owner, name, "permission");
  assertOwnerScope(owner);
  await writeCasdoorApi(`${casdoorAuth.status().config.issuer}/api/delete-permission`, { owner: owner.trim(), name: name.trim() });
}
