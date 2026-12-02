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

export interface FolderTrustEvaluatorOptions {
   
  isFolderTrusted: (folder: string) => boolean | Promise<boolean>;
}

export class FolderTrustEvaluator implements AuthorizationEvaluator {
  readonly name: AuthorizationSource = "folder_trust";
  readonly priority: number = 30;  
  private readonly isFolderTrusted: FolderTrustEvaluatorOptions["isFolderTrusted"];

  constructor(options: FolderTrustEvaluatorOptions) {
    this.isFolderTrusted = options.isFolderTrusted;
  }

  matches(req: AuthorizationRequest): boolean {
    return typeof req.context?.folder === "string" && req.context.folder.length > 0;
  }

  async evaluate(req: AuthorizationRequest): Promise<AuthorizationDecision | null> {
    const folder = req.context!.folder as string;
    const trusted = await this.isFolderTrusted(folder);

    if (trusted) {
      return {
        allowed: true,
        reason: `folder is trusted: ${folder}`,
        code: "FOLDER_TRUSTED",
        source: "folder_trust",
        matchedRule: `${folder}:trusted`,
      };
    }
    return {
      allowed: false,
      reason: `folder is not trusted: ${folder}`,
      code: "FOLDER_UNTRUSTED",
      source: "folder_trust",
      matchedRule: `${folder}:untrusted`,
    };
  }
}
