/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain, type BrowserWindow } from "electron";
import { auditTrail } from "../diagnostics/auditLog";
import { confirmDangerousAction } from "./nativeConfirm";
import { requireApprovedSavePath } from "./savePathApproval";
import { emitDomainChanged } from "./domainEvents";

const LIST_LIMIT_MAX = 1000;

export function registerAuditIpc(getWindow: () => BrowserWindow | null): void {
  ipcMain.handle("audit:list", async (_e, args?: { limit?: number; cursor?: string }) => {
    const limit = Math.min(Math.max(1, Math.floor(args?.limit ?? 200)), LIST_LIMIT_MAX);
    return auditTrail.list(limit, args?.cursor);
  });

  ipcMain.handle("audit:record", async (_e, args?: { event?: string; outcome?: "allow" | "deny" | "success" | "failure" | "info"; subject?: string; detail?: Record<string, unknown> }) => {
    if (!args?.event || typeof args.event !== "string") {
      return { ok: false, error: "Missing event name" };
    }
    const allowedOutcomes = new Set(["allow", "deny", "success", "failure", "info"] as const);
    const outcome = (args.outcome && allowedOutcomes.has(args.outcome)) ? args.outcome : "info";
    const event = await auditTrail.record({
      event: args.event.slice(0, 64),
      outcome,
      subject: args.subject?.slice(0, 96),
      detail: args.detail && typeof args.detail === "object" ? args.detail : undefined,
      source: "renderer",
    });
    emitDomainChanged("audit");

    return { ok: true as const, id: event.id, at: event.at };
  });

  ipcMain.handle("audit:clear", async () => {

    await confirmDangerousAction({
      window: getWindow(),
      title: "Clear Audit Logs",
      message: "The application requests to clear local audit logs",
      detail: "This operation cannot be undone (no remote backup).",
      confirmLabel: "Clear",
    });
    await auditTrail.clear();
    emitDomainChanged("audit");
    return { ok: true };
  });

  ipcMain.handle("audit:export", async (_e, args?: { path?: string; format?: string; limit?: number }) => {
    if (!args?.path || typeof args.path !== "string") {
      return { ok: false as const, error: "Missing export path: choose a destination file in the save dialog first" };
    }
    let target: string;
    try {
      target = requireApprovedSavePath(args.path);
    } catch (error) {
       
      return { ok: false as const, error: String((error as Error)?.message ?? error) };
    }
    const format = args.format === "json" ? "json" : "jsonl";
    try {
      const result = await auditTrail.exportTo(target, {
        format,
        ...(typeof args.limit === "number" ? { limit: args.limit } : {}),
      });
      return { ok: true as const, ...result };
    } catch (error) {
      return { ok: false as const, error: String((error as Error)?.message ?? error) };
    }
  });
}
