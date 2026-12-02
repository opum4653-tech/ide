/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface AuthorizationRequest {
   
  subject: string;
   
  action: string;
   
  resource: string;
   
  context?: AuthorizationContext;
}

export interface AuthorizationContext {
   
  tool?: string;
   
  pattern?: string;
   
  tenantId?: string;
   
  resourceId?: string;
   
  capability?: string;
   
  permission?: string;
   
  plugin?: string;
   
  folder?: string;
   
  [key: string]: unknown;
}

export type AuthorizationSource =
  | "pi"
  | "casdoor"
  | "folder_trust"
  | "plugin_capability"
  | "default";

export type AuthorizationCode =
   
  | "PI_ALLOW_RULE" | "PI_DENY_RULE" | "PI_ASK_RULE"
   
  | "CASDOOR_AUTHORIZED"
  | "CASDOOR_SIGNED_OUT"
  | "CASDOOR_TENANT_REQUIRED"
  | "CASDOOR_TENANT_MEMBERSHIP_REQUIRED"
  | "CASDOOR_USER_FORBIDDEN"
  | "CASDOOR_PERMISSION_DENIED"
   
  | "FOLDER_TRUSTED" | "FOLDER_UNTRUSTED"
   
  | "PLUGIN_CAPABILITY_ALLOWED" | "PLUGIN_CAPABILITY_DENIED"
   
  | "DEFAULT_DENY" | "DEFAULT_ALLOW";

export interface AuthorizationDecision {
   
  allowed: boolean;
   
  reason: string;
   
  code: AuthorizationCode;
   
  source: AuthorizationSource;
   
  matchedRule?: string;
   
  durationMs?: number;
}

export interface AuthorizationEvaluator {
   
  readonly name: AuthorizationSource;
   
  readonly priority: number;
   
  matches(req: AuthorizationRequest): boolean;
   
  evaluate(req: AuthorizationRequest): Promise<AuthorizationDecision | null>;
}

export interface AuditWriter {
  append(entry: AuditDecisionEntry): Promise<void>;
}

export interface AuditDecisionEntry {
  subject?: string;
  action: string;
  resource: string;
  allowed: boolean;
  code: AuthorizationCode;
  source: AuthorizationSource;
  matchedRule?: string;
  reason?: string;
}
