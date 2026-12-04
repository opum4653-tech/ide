/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app } from "electron";
import { appendFile, readFile, rename, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID, createHash } from "node:crypto";

export type AuditOutcome = "allow" | "deny" | "success" | "failure" | "info";

export interface AuditEvent {
  id: string;
  at: string;
  event: string;
  outcome: AuditOutcome;
  source: "renderer" | "main" | "ipc" | "plugin" | "casdoor";
  subject?: string;
  detail?: Record<string, unknown>;
  hash?: string;
}

export type AuditExportFormat = "jsonl" | "json";

export interface AuditExportResult {
   
  path: string;
   
  count: number;
  bytes: number;
  format: AuditExportFormat;
  exportedAt: string;
}

export function serializeAuditEvents(events: AuditEvent[], format: AuditExportFormat, exportedAt: string): string {
  if (format === "json") {
    return `${JSON.stringify({ exportedAt, count: events.length, events }, null, 2)}\n`;
  }
  return events.length === 0 ? "" : `${events.map((event) => JSON.stringify(event)).join("\n")}\n`;
}

const FILE_NAME = "audit.jsonl";
const DEFAULT_MAX = 1000;
const MAX_BYTES = 4 * 1024 * 1024;

function resolveMax(): number {
  const raw = Number.parseInt(process.env.NINIDE_AUDIT_MAX ?? "", 10);
  return Number.isInteger(raw) && raw >= 100 && raw <= 50_000 ? raw : DEFAULT_MAX;
}

function auditPath(): string {
  return join(app.getPath("userData"), FILE_NAME);
}

class AuditTrail {
  private buffer: AuditEvent[] = [];
  private max = resolveMax();
  private loaded = false;
  private loading: Promise<void> | null = null;

  async load(): Promise<void> {
    if (this.loaded) return;
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        const content = await readFile(auditPath(), "utf8");
        const lines = content.split("\n").filter(Boolean);
        const tail = lines.slice(-this.max);
        const parsed: AuditEvent[] = [];
        for (const line of tail) {
          try {
            parsed.push(JSON.parse(line) as AuditEvent);
          } catch {
             
          }
        }
        this.buffer = parsed;
      } catch (error: unknown) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
          console.warn("[audit] failed to load audit.jsonl", error);
        }
        this.buffer = [];
      } finally {
        this.loaded = true;
      }
    })();
    return this.loading;
  }

  async record(input: Omit<AuditEvent, "id" | "at" | "hash"> & Partial<Pick<AuditEvent, "id" | "at">>): Promise<AuditEvent> {
    await this.load();

    let hostHash: string | undefined;
    let hostId: string | undefined;
    let hostAt: string | undefined;
    try {
      const { auditAppendViaBridge } = await import("../host/bridges/agentAuditBridge");
      const appended = await auditAppendViaBridge({
        kind: input.event,
        outcome: input.outcome,
        action: input.event,
        ...(input.subject ? { subject: input.subject } : {}),
        ...(input.detail ? { detail: input.detail } : {}),
      });
      hostHash = appended.hash;
      hostId = appended.id;
      hostAt = appended.at;
    } catch (error) {
      console.warn("[audit] host-core append failed", error);
    }

    const event: AuditEvent = {
      id: hostId ?? input.id ?? randomUUID(),
      at: hostAt ?? input.at ?? new Date().toISOString(),
      event: input.event,
      outcome: input.outcome,
      source: input.source,
      subject: input.subject,
      detail: hostHash ? { ...input.detail, hostHash } : input.detail,
    };

    const prev = this.buffer[this.buffer.length - 1]?.hash ?? "";
    event.hash = createHash("sha256").update(`${prev}|${event.id}|${event.at}|${event.event}|${event.outcome}|${event.source}|${event.subject ?? ""}`).digest("hex").slice(0, 16);
    this.buffer.push(event);
    if (this.buffer.length > this.max) {
      this.buffer.splice(0, this.buffer.length - this.max);
    }
    try {
      await appendFile(auditPath(), `${JSON.stringify(event)}\n`, "utf8");
    } catch (error) {
      console.warn("[audit] append failed", error);
    }
     
    if (this.buffer.length === this.max) {
      try {
        const blob = `${this.buffer.map((e) => JSON.stringify(e)).join("\n")}\n`;
        if (Buffer.byteLength(blob, "utf8") > MAX_BYTES) {

          const temporary = `${auditPath()}.${process.pid}.${Date.now()}.trim.tmp`;
          await writeFile(temporary, blob, "utf8");
          await rename(temporary, auditPath());
        }
      } catch (error) {
        console.warn("[audit] trim failed", error);
      }
    }
    return event;
  }

  async list(limit = 200, cursor?: string): Promise<{ events: AuditEvent[]; nextCursor?: string }> {
    await this.load();
    const slice = cursor ? this.buffer.slice(this.buffer.findIndex((e) => e.id === cursor) + 1) : this.buffer;
    const end = slice.length;
    const start = Math.max(0, end - limit);
    const events = slice.slice(start, end);
    const nextCursor = start > 0 ? slice[start - 1]?.id : undefined;
    return { events, nextCursor };
  }

  async clear(): Promise<void> {
    this.buffer = [];
    try {
      await truncate(auditPath(), 0);
    } catch (error) {
      console.warn("[audit] clear failed", error);
    }
  }

  async exportTo(target: string, options?: { format?: AuditExportFormat; limit?: number }): Promise<AuditExportResult> {
    await this.load();
    const format: AuditExportFormat = options?.format === "json" ? "json" : "jsonl";
    const requested = options?.limit ?? this.buffer.length;
    const limit = Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : this.buffer.length;
    const events = this.buffer.slice(Math.max(0, this.buffer.length - limit));
    const exportedAt = new Date().toISOString();
    const blob = serializeAuditEvents(events, format, exportedAt);
    try {
      await writeFile(target, blob, { encoding: "utf8", mode: 0o600 });
    } catch (error) {
      await this.record({
        event: "audit.export",
        outcome: "failure",
        source: "main",
        subject: target,
        detail: { format, error: String((error as Error)?.message ?? error) },
      }).catch(() => undefined);
      throw error;
    }
    const result: AuditExportResult = {
      path: target,
      count: events.length,
      bytes: Buffer.byteLength(blob, "utf8"),
      format,
      exportedAt,
    };
    await this.record({
      event: "audit.export",
      outcome: "success",
      source: "main",
      subject: target,
      detail: { format, count: result.count, bytes: result.bytes },
    }).catch(() => undefined);
    return result;
  }
}

export const auditTrail = new AuditTrail();
