/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type {
  AuditDecisionEntry,
  AuditWriter,
} from "./types.ts";

export type AuditAppendFn = (params: {
  kind: string;
  outcome: "allow" | "deny" | "success" | "failure" | "info";
  action: string;
  subject?: string;
  resource?: string;
  reason?: string;
  code?: string;
  provider?: string;
  target?: string;
}) => Promise<{ id: string; at: string }>;

export interface CreateAuditWriterOptions {
  auditAppend: AuditAppendFn | null;
   
  actionPrefix?: string;
   
  onError?: (err: unknown) => void;
}

export function createHostCoreAuditWriter(options: CreateAuditWriterOptions): AuditWriter | null {
  const { auditAppend, actionPrefix = "authz", onError } = options;
  if (!auditAppend) return null;

  return {
    async append(entry: AuditDecisionEntry): Promise<void> {
      const kind = mapCodeToAuditKind(entry.code);
      const outcome: "allow" | "deny" = entry.allowed ? "allow" : "deny";
      const action = `${actionPrefix}.${entry.action}`;
      try {
        await auditAppend({
          kind,
          outcome,
          action,
          ...(entry.subject ? { subject: entry.subject } : {}),
          ...(entry.resource ? { resource: entry.resource } : {}),
          ...(entry.code ? { code: entry.code } : {}),
          ...(entry.reason ? { reason: entry.reason } : {}),
          ...(entry.matchedRule ? { target: entry.matchedRule } : {}),
        });
      } catch (err) {
        if (onError) onError(err);
        else {
          // eslint-disable-next-line no-console
          console.warn(
            "[auth-policy/audit-bridge] host-core audit.append failed:",
            err instanceof Error ? err.message : String(err),
          );
        }
      }
    },
  };
}

function mapCodeToAuditKind(code: string): string {
  if (code.startsWith("FOLDER_")) return "folder_trust";
  if (code.startsWith("PLUGIN_")) return "plugin";
   
  return "permission";
}
