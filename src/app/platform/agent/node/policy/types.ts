/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type ExecutionPolicyDecision = "allow" | "ask" | "deny";

export interface ExecutionPolicyEvaluation {
  readonly decision: ExecutionPolicyDecision;
  readonly reason?: string;
}
