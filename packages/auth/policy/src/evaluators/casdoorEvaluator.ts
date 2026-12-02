/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  AuthorizationCode,
  AuthorizationDecision,
  AuthorizationEvaluator,
  AuthorizationRequest,
  AuthorizationSource,
} from "../types.ts";

export interface CasdoorIdentityLike {
  subject?: string;
  isAdmin?: boolean;
  isForbidden?: boolean;
  isDeleted?: boolean;
  tenantMemberships?: ReadonlyArray<{
    tenantId: string;
    capabilities?: readonly string[];
    permissions?: readonly string[];
    tenantPermissions?: readonly string[];
    isTenantAdmin?: boolean;
  }>;
}

export interface CasdoorEvaluatorOptions {
  identity: CasdoorIdentityLike | null;
   
  activeTenantId?: string;
   
  authorize: (input: {
    identity: CasdoorIdentityLike | null;
    activeTenantId?: string;
    requirement:
      | { capability: string }
      | { permission: string }
      | { resource: string; action: string; resourceId?: string };
  }) => { allowed: boolean; reason: string; code: string; tenantId?: string; subject?: string };
}

export class CasdoorEvaluator implements AuthorizationEvaluator {
  readonly name: AuthorizationSource = "casdoor";
  readonly priority: number = 50;  
  private readonly options: CasdoorEvaluatorOptions;

  constructor(options: CasdoorEvaluatorOptions) {
    this.options = options;
  }

  matches(req: AuthorizationRequest): boolean {
    const ctx = req.context;
    return Boolean(
      ctx?.capability ||
      ctx?.permission ||
      (ctx?.resource && typeof req.action === "string"),
    );
  }

  async evaluate(req: AuthorizationRequest): Promise<AuthorizationDecision | null> {
    const ctx = req.context ?? {};
    let requirement:
      | { capability: string }
      | { permission: string }
      | { resource: string; action: string; resourceId?: string };
    if (ctx.capability) {
      requirement = { capability: ctx.capability as string };
    } else if (ctx.permission) {
      requirement = { permission: ctx.permission as string };
    } else {
      requirement = {
        resource: ctx.resource as string,
        action: req.action,
        ...(typeof ctx.resourceId === "string" ? { resourceId: ctx.resourceId } : {}),
      };
    }

    const result = this.options.authorize({
      identity: this.options.identity,
      ...(this.options.activeTenantId ? { activeTenantId: this.options.activeTenantId } : {}),
      requirement,
    });

    const code = mapCasdoorCodeToAuthCode(result.code, result.allowed);
    return {
      allowed: result.allowed,
      reason: result.reason,
      code,
      source: "casdoor",
      ...(result.tenantId ? { matchedRule: `tenant:${result.tenantId}` } : {}),
    };
  }
}

function mapCasdoorCodeToAuthCode(rawCode: string, allowed: boolean): AuthorizationCode {
  if (allowed) return "CASDOOR_AUTHORIZED";
  switch (rawCode) {
    case "CASDOOR_SIGNED_OUT": return "CASDOOR_SIGNED_OUT";
    case "CASDOOR_TENANT_REQUIRED": return "CASDOOR_TENANT_REQUIRED";
    case "CASDOOR_TENANT_MEMBERSHIP_REQUIRED": return "CASDOOR_TENANT_MEMBERSHIP_REQUIRED";
    case "CASDOOR_USER_FORBIDDEN": return "CASDOOR_USER_FORBIDDEN";
    case "CASDOOR_PERMISSION_DENIED": return "CASDOOR_PERMISSION_DENIED";
    default: return "CASDOOR_PERMISSION_DENIED";
  }
}
