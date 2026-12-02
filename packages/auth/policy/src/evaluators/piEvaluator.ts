/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolvePermissionAction, type PermissionRule } from "@ninide/auth-permission";
import type {
  AuthorizationDecision,
  AuthorizationEvaluator,
  AuthorizationRequest,
  AuthorizationSource,
} from "../types.ts";

export interface PiPermissionEvaluatorOptions {
   
  rules: PermissionRule[];
   
  evaluateViaBridge?: (tool: string, pattern?: string) => Promise<"allow" | "deny" | "ask" | undefined>;
}

export class PiPermissionEvaluator implements AuthorizationEvaluator {
  readonly name: AuthorizationSource = "pi";
  readonly priority: number = 100;  
  private readonly rules: PermissionRule[];
  private readonly evaluateViaBridge?: PiPermissionEvaluatorOptions["evaluateViaBridge"];

  constructor(options: PiPermissionEvaluatorOptions) {
    this.rules = options.rules;
    this.evaluateViaBridge = options.evaluateViaBridge;
  }

  matches(req: AuthorizationRequest): boolean {
    return typeof req.context?.tool === "string" && req.context.tool.length > 0;
  }

  async evaluate(req: AuthorizationRequest): Promise<AuthorizationDecision | null> {
    const tool = req.context!.tool as string;
    const pattern = typeof req.context?.pattern === "string" ? req.context.pattern : undefined;

    let action: "allow" | "deny" | "ask" | undefined;
    if (this.evaluateViaBridge) {
      action = await this.evaluateViaBridge(tool, pattern);
    } else {
      action = resolvePermissionAction(this.rules, tool, pattern);
    }

    if (action === undefined) return null;

    const matchedRule = `${tool}${pattern ? `(${pattern})` : ""}`;
    if (action === "deny") {
      return {
        allowed: false,
        reason: `pi rule denied ${matchedRule}`,
        code: "PI_DENY_RULE",
        source: "pi",
        matchedRule,
      };
    }
    if (action === "ask") {
       
      return {
        allowed: false,
        reason: `pi rule requires confirmation for ${matchedRule}`,
        code: "PI_ASK_RULE",
        source: "pi",
        matchedRule,
      };
    }
     
    return {
      allowed: true,
      reason: `pi rule allowed ${matchedRule}`,
      code: "PI_ALLOW_RULE",
      source: "pi",
      matchedRule,
    };
  }
}
