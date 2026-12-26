/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { appendFile, mkdir, open, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { NinsorAgentSessionEventBridge, type SessionEventLogQuery, type SessionEventRecord } from "../host/ninsorAgent/ninsorAgentEventBridge";

export type { SessionEventLogQuery, SessionEventRecord };

interface SessionEventLogConstructorOptions {
  databasePath?: string;
  legacyPath?: string;
  maxEntries?: number;
   
  maxFileBytes?: number;
}

const DEFAULT_MAX_FILE_BYTES = 8 * 1024 * 1024;
 
const INITIAL_TAIL_BYTES = 512 * 1024;
const MAX_TAIL_READ_BYTES = 8 * 1024 * 1024;

function resolveFilePath(filePathOrOptions: string | SessionEventLogConstructorOptions | undefined): string | undefined {
  if (typeof filePathOrOptions === "string") return filePathOrOptions;
  if (filePathOrOptions?.legacyPath) return filePathOrOptions.legacyPath;
  if (filePathOrOptions?.databasePath) return filePathOrOptions.databasePath;
  return undefined;
}

function resolveMaxEntries(filePathOrOptions: string | SessionEventLogConstructorOptions | undefined, maxEntriesArg?: number): number {
  if (typeof filePathOrOptions === "object" && filePathOrOptions !== null && typeof filePathOrOptions.maxEntries === "number") {
    return filePathOrOptions.maxEntries;
  }
  if (typeof maxEntriesArg === "number") return maxEntriesArg;
  return 2000;
}

function resolveMaxFileBytes(filePathOrOptions: string | SessionEventLogConstructorOptions | undefined): number {
  if (typeof filePathOrOptions === "object" && filePathOrOptions !== null && typeof filePathOrOptions.maxFileBytes === "number") {
    return Math.max(0, filePathOrOptions.maxFileBytes);
  }
  return DEFAULT_MAX_FILE_BYTES;
}

/**
 * Strips heavy accumulated `partial` and redundant `message` snapshots from high-frequency
 * streaming token updates before keeping them in the bounded log or persisting to disk.
 */
function compactStreamingRecord(record: SessionEventRecord): SessionEventRecord {
  if (
    record.type !== "assistant/message_update"
    && record.type !== "assistant/update"
    && record.type !== "message_update"
  ) {
    return record;
  }
  const payload = record.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return record;
  }
  const obj = payload as Record<string, unknown>;
  const ame = obj.assistantMessageEvent;
  if (!ame || typeof ame !== "object" || Array.isArray(ame)) {
    return record;
  }
  const ameRec = ame as Record<string, unknown>;
  if (!("partial" in ameRec) && !("message" in obj)) {
    return record;
  }
  const { partial: _omittedPartial, ...restAme } = ameRec;
  const { message: _omittedMessage, ...restObj } = obj;
  return {
    ...record,
    payload: {
      ...restObj,
      assistantMessageEvent: restAme,
    },
  };
}

function parseLines(lines: readonly string[]): SessionEventRecord[] {
  const records: SessionEventRecord[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as SessionEventRecord;
      if (typeof parsed?.sequence === "number") records.push(compactStreamingRecord(parsed));
    } catch {

    }
  }
  return records;
}

export interface TailReadHandle {
  stat(): Promise<{ size: number }>;
  read(buffer: Uint8Array, offset: number, length: number, position: number): Promise<unknown>;
  close(): Promise<void>;
}

export async function readTailRecords(
  filePath: string,
  maxEntries: number,
  openHandle: (path: string) => Promise<TailReadHandle> = (path) => open(path, "r") as Promise<never>,
): Promise<{ records: SessionEventRecord[]; size: number }> {
  const handle = await openHandle(filePath).catch((error: NodeJS.ErrnoException) => {
    if (error?.code === "ENOENT") return null;
    throw error;
  });
  if (!handle) return { records: [], size: 0 };
  try {
    const { size } = await handle.stat();
    const cappedTotal = Math.min(size, MAX_TAIL_READ_BYTES);
    let window = Math.min(cappedTotal, INITIAL_TAIL_BYTES);
    for (;;) {
      const position = size - window;
      const buffer = Buffer.alloc(window);
      if (window > 0) await handle.read(buffer, 0, window, position);
      const lines = buffer.toString("utf8").split(/\r?\n/);

      if (position > 0) lines.shift();
      const records = parseLines(lines);
      if (records.length >= maxEntries || window >= cappedTotal || position === 0) {
        return { records: records.slice(-maxEntries), size };
      }
      window = Math.min(cappedTotal, window * 2);
    }
  } finally {
    await handle.close();
  }
}

export class SessionEventLog extends NinsorAgentSessionEventBridge {
  private readonly filePath: string | undefined;
  private readonly maxFileBytes: number;
  private readonly retainedCount: number;
  private writeQueue: Promise<void> = Promise.resolve();
  private bytesOnDisk = 0;
  private dirEnsured = false;
  private pendingLines: string[] = [];
  private pendingBytes = 0;
  private flushScheduled = false;

  constructor(filePathOrOptions?: string | SessionEventLogConstructorOptions, maxEntries?: number) {
    const retained = resolveMaxEntries(filePathOrOptions, maxEntries);
    super({ maxEntries: retained });
    this.retainedCount = retained;
    this.filePath = resolveFilePath(filePathOrOptions);
    this.maxFileBytes = resolveMaxFileBytes(filePathOrOptions);
  }

  append(record: SessionEventRecord): void {
    const compact = compactStreamingRecord(record);
    super.append(compact);
    if (!this.filePath) return;
    const line = `${JSON.stringify(compact)}\n`;
    this.pendingLines.push(line);
    this.pendingBytes += Buffer.byteLength(line, "utf8");
    if (!this.flushScheduled) {
      this.flushScheduled = true;
      this.writeQueue = this.writeQueue.then(() => this.drainPendingWrites());
    }
  }

  async flush(): Promise<void> {
    if (!this.filePath) return;
    while (this.flushScheduled || this.pendingLines.length > 0) {
      await this.writeQueue;
    }
    await this.writeQueue;
  }

  fileSize(): number {
    return this.bytesOnDisk;
  }

  async load(): Promise<SessionEventRecord[]> {
    if (!this.filePath) return super.load();
    const { records, size } = await this.readTail();
    this.bytesOnDisk = size;
    for (const record of records) super.append(record);
    if (size > this.maxFileBytes) {
      this.writeQueue = this.writeQueue.then(() => this.rotate());
    }
    return records;
  }

  private async readTail(): Promise<{ records: SessionEventRecord[]; size: number }> {
    return readTailRecords(this.filePath!, this.retainedCount);
  }

  private async drainPendingWrites(): Promise<void> {
    this.flushScheduled = false;
    if (this.pendingLines.length === 0 || !this.filePath) return;
    const batch = this.pendingLines.splice(0);
    const batchBytes = this.pendingBytes;
    this.pendingBytes = 0;

    if (!this.dirEnsured) {
      await mkdir(dirname(this.filePath), { recursive: true }).catch(() => undefined);
      this.dirEnsured = true;
    }
    await appendFile(this.filePath, batch.join(""), "utf8");
    this.bytesOnDisk += batchBytes;
    if (this.bytesOnDisk > this.maxFileBytes) {
      await this.rotate();
    }
  }

  private async rotate(): Promise<void> {
    if (!this.filePath) return;
    const snapshot = super.snapshot();
    const targetBytes = Math.max(1024, Math.floor(this.maxFileBytes * 0.7));
    const keptLines: string[] = [];
    let totalBytes = 0;
    for (let index = snapshot.length - 1; index >= 0; index -= 1) {
      const line = `${JSON.stringify(snapshot[index])}\n`;
      const lineBytes = Buffer.byteLength(line, "utf8");
      if (keptLines.length > 0 && totalBytes + lineBytes > targetBytes) break;
      keptLines.push(line);
      totalBytes += lineBytes;
    }
    keptLines.reverse();
    const body = keptLines.join("");
    const temp = `${this.filePath}.rotate`;
    if (!this.dirEnsured) {
      await mkdir(dirname(this.filePath), { recursive: true }).catch(() => undefined);
      this.dirEnsured = true;
    }
    await writeFile(temp, body, "utf8");
    await rename(temp, this.filePath);
    this.bytesOnDisk = totalBytes;
  }
}
