/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { invoke } from "@ninide/platform/electron-api";

export type AuditOutcome = "allow" | "deny" | "success" | "failure" | "info";
export type AuditSource = "renderer" | "main" | "ipc" | "plugin" | "casdoor";

export interface AuditEvent {
  id: string;
  at: string;
  event: string;
  outcome: AuditOutcome;
  source: AuditSource;
  subject?: string;
  detail?: Record<string, unknown>;
  hash?: string;
}

export function auditList(args?: { limit?: number; cursor?: string }): Promise<{ events: AuditEvent[]; nextCursor?: string }> {
  return invoke("audit:list", args);
}

export function auditRecord(args: { event: string; outcome?: AuditOutcome; subject?: string; detail?: Record<string, unknown> }): Promise<{ ok: true; id: string; at: string } | { ok: false; error: string }> {
  return invoke("audit:record", args);
}

export function auditClear(): Promise<{ ok: true }> {
  return invoke("audit:clear");
}

export type AuditExportFormat = "jsonl" | "json";

export interface AuditExportOutcome {
  ok: boolean;
   
  path?: string;
  count?: number;
  bytes?: number;
  format?: AuditExportFormat;
   
  error?: string;
}

export function auditExport(args: { path: string; format?: AuditExportFormat; limit?: number }): Promise<AuditExportOutcome> {
  return invoke("audit:export", args);
}
