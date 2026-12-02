/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type CasdoorLifecycleKind =
  | "login"
  | "login-failed"
  | "refresh"
  | "logout"
  | "tenant-switch"
  | "session-invalidated"
  | "member-revoked"
  | "config-change"
  | "state-change";

export interface CasdoorLifecycleEvent {
  kind: CasdoorLifecycleKind;
  at: string;
  status: "signed_out" | "signed_in" | "configuration_needed" | "error";
  scope: string;
  previousScope: string;
  scopeChanged: boolean;
  tenantId?: string;
}
