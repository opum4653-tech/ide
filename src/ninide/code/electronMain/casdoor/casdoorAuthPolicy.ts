/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  authorizeCasdoorTenant,
  casdoorTenantMembership,
  type CasdoorAuthorizationDecision,
  type CasdoorAuthorizationRequirement,
  type CasdoorResourceAuthorizationRequest,
} from "@ninide/auth-casdoor";
import { casdoorAudit } from "./casdoorAudit";
import { fetchCasdoorWithTimeout } from "./casdoorAuthToken";
import type { CasdoorAuthConfig, CasdoorSessionView } from "./casdoorAuthStore";

export function throwCasdoorAuthorizationError(decision: CasdoorAuthorizationDecision, message: string, includeResource = false): never {
  const error = new Error(`${decision.code}: ${message}`) as Error & {
    code?: string;
    reason?: string;
    tenantId?: string;
    subject?: string;
    resource?: string;
    action?: string;
  };
  error.name = "CasdoorAuthorizationError";
  error.code = decision.code;
  error.reason = decision.reason;
  error.tenantId = decision.tenantId;
  error.subject = decision.subject;
  if (includeResource) {
    error.resource = decision.resource;
    error.action = decision.action;
  }
  throw error;
}

export function evaluateAuthorizationDecision(
  status: CasdoorSessionView,
  requirement: CasdoorAuthorizationRequirement,
): CasdoorAuthorizationDecision {
  const decision = authorizeCasdoorTenant(status.identity, status.tenantContext.activeTenantId, requirement);
  const resource = "resource" in requirement ? requirement.resource : undefined;
  const action = "resource" in requirement ? requirement.action : "check";
  void casdoorAudit.record({
    event: "authorization",
    outcome: decision.allowed ? "allow" : "deny",
    subject: decision.subject,
    tenantId: decision.tenantId,
    resource: resource ?? ("capability" in requirement ? requirement.capability : requirement.permission),
    action,
    reason: decision.reason,
    code: decision.code,
  });
  return decision;
}

export async function enforceRemoteCasdoorResource(
  config: CasdoorAuthConfig,
  status: CasdoorSessionView,
  request: CasdoorResourceAuthorizationRequest,
  authorizeLocal: (request: CasdoorResourceAuthorizationRequest) => boolean,
): Promise<boolean> {
  const secret = process.env.NINIDE_CASDOOR_CLIENT_SECRET;
  const enforcerId = config.enforcerId;
  const activeTenantId = status.tenantContext.activeTenantId;
  const input = request as unknown as Record<string, unknown> | null | undefined;
  const resource = typeof input?.resource === "string" ? input.resource.trim() : "";
  const action = typeof input?.action === "string" ? input.action.trim() : "";
  const tenantId = typeof input?.tenantId === "string" ? input.tenantId.trim() : undefined;
  const resourceId = typeof input?.resourceId === "string" ? input.resourceId.trim() : undefined;
  if (!resource || !action || (input?.tenantId !== undefined && !tenantId) || (tenantId && tenantId !== activeTenantId)) {
    void casdoorAudit.record({
      event: "authorization.remote",
      outcome: "deny",
      subject: status.identity?.subject,
      tenantId: activeTenantId,
      resource: resource || (typeof input?.resource === "string" ? input.resource : undefined),
      action: action || (typeof input?.action === "string" ? input.action : undefined),
      reason: tenantId && tenantId !== activeTenantId ? "tenant_context_mismatch" : "invalid_resource_request",
    });
    return false;
  }
  const localAllowed = authorizeLocal({ tenantId, resource, resourceId, action });
  if (!status.identity || status.identity.isForbidden || status.identity.isDeleted || !activeTenantId) return false;
  if (!casdoorTenantMembership(status.identity, activeTenantId)) return false;
  if (!secret || !enforcerId) return localAllowed;
  try {
    const object = resourceId || resource;
    const response = await fetchCasdoorWithTimeout(`${config.issuer}/api/enforce?${new URLSearchParams({ enforcerId }).toString()}`, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        authorization: `Basic ${Buffer.from(`${config.clientId}:${secret}`, "utf8").toString("base64")}`,
      },
      body: JSON.stringify([status.identity.subject, object, action]),
    });
    const payload = await response.json().catch(() => null) as { status?: string; data?: unknown } | null;
    const allowed = response.ok && payload?.status !== "error" && Array.isArray(payload?.data) && payload.data.some((value) => value === true);
    void casdoorAudit.record({
      event: "authorization.remote",
      outcome: allowed ? "allow" : "deny",
      subject: status.identity.subject,
      tenantId: activeTenantId,
      resource,
      action,
      reason: allowed ? "casbin_allow" : "casbin_deny",
    });
    return allowed;
  } catch (error) {
    void casdoorAudit.record({
      event: "authorization.remote",
      outcome: "deny",
      subject: status.identity.subject,
      tenantId: activeTenantId,
      resource,
      action,
      reason: error instanceof Error ? error.message : "casbin_request_failed",
    });
    return false;
  }
}
