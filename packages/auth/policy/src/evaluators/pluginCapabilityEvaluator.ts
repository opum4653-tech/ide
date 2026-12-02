/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  AuthorizationDecision,
  AuthorizationEvaluator,
  AuthorizationRequest,
  AuthorizationSource,
} from "../types.ts";

export interface PluginCapabilityEvaluatorOptions {

  isPluginAllowed: (plugin: string, action: string) => boolean | Promise<boolean>;
}

export class PluginCapabilityEvaluator implements AuthorizationEvaluator {
  readonly name: AuthorizationSource = "plugin_capability";
  readonly priority: number = 20;  
  private readonly isPluginAllowed: PluginCapabilityEvaluatorOptions["isPluginAllowed"];

  constructor(options: PluginCapabilityEvaluatorOptions) {
    this.isPluginAllowed = options.isPluginAllowed;
  }

  matches(req: AuthorizationRequest): boolean {
    return typeof req.context?.plugin === "string" && req.context.plugin.length > 0;
  }

  async evaluate(req: AuthorizationRequest): Promise<AuthorizationDecision | null> {
    const plugin = req.context!.plugin as string;
    const allowed = await this.isPluginAllowed(plugin, req.action);

    if (allowed) {
      return {
        allowed: true,
        reason: `plugin capability allowed: ${plugin}.${req.action}`,
        code: "PLUGIN_CAPABILITY_ALLOWED",
        source: "plugin_capability",
        matchedRule: `${plugin}:${req.action}`,
      };
    }
    return {
      allowed: false,
      reason: `plugin capability denied: ${plugin}.${req.action}`,
      code: "PLUGIN_CAPABILITY_DENIED",
      source: "plugin_capability",
      matchedRule: `${plugin}:${req.action}`,
    };
  }
}
