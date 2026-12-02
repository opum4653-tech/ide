/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { appendFile, mkdir, open, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { PiSessionEventBridge, type SessionEventLogQuery, type SessionEventRecord } from "../host/piEventBridge";

export type { SessionEventLogQuery, SessionEventRecord };

interface SessionEventLogConstructorOptions {
  databasePath?: string;
  legacyPath?: string;
  maxEntries?: number;
   
  maxFileBytes?: number;
}

const DEFAULT_MAX_FILE_BYTES = 32 * 1024 * 1024;
 
const INITIAL_TAIL_BYTES = 1024 * 1024;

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

function parseLines(lines: readonly string[]): SessionEventRecord[] {
  const records: SessionEventRecord[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed = JSON.parse(trimmed) as SessionEventRecord;
      if (typeof parsed?.sequence === "number") records.push(parsed);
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
    let window = Math.min(size, INITIAL_TAIL_BYTES);
    for (;;) {
      const position = size - window;
      const buffer = Buffer.alloc(window);
      if (window > 0) await handle.read(buffer, 0, window, position);
      const lines = buffer.toString("utf8").split(/\r?\n/);

      if (position > 0) lines.shift();
      const records = parseLines(lines);
      if (records.length >= maxEntries || position === 0) {
        return { records: records.slice(-maxEntries), size };
      }
      window = Math.min(size, window * 2);
    }
  } finally {
    await handle.close();
  }
}

export class SessionEventLog extends PiSessionEventBridge {
  private readonly filePath: string | undefined;
  private readonly maxFileBytes: number;
  private readonly retainedCount: number;
  private writeQueue: Promise<void> = Promise.resolve();
  private bytesOnDisk = 0;

  constructor(filePathOrOptions?: string | SessionEventLogConstructorOptions, maxEntries?: number) {
    const retained = resolveMaxEntries(filePathOrOptions, maxEntries);
    super({ maxEntries: retained });
    this.retainedCount = retained;
    this.filePath = resolveFilePath(filePathOrOptions);
    this.maxFileBytes = resolveMaxFileBytes(filePathOrOptions);
  }

  append(record: SessionEventRecord): void {
    super.append(record);
    if (!this.filePath) return;
    this.writeQueue = this.enqueueWrite(record);
  }

  async flush(): Promise<void> {
    if (!this.filePath) return;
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

  private enqueueWrite(record: SessionEventRecord): Promise<void> {
    return this.writeQueue.then(async () => {
      const payload = JSON.stringify(record);
      await mkdir(dirname(this.filePath!), { recursive: true }).catch(() => undefined);
      await appendFile(this.filePath!, `${payload}\n`, "utf8");
      this.bytesOnDisk += Buffer.byteLength(payload) + 1;
      if (this.bytesOnDisk > this.maxFileBytes) await this.rotate();
    });
  }

  private async rotate(): Promise<void> {
    if (!this.filePath) return;
    const encoded = super.snapshot().map((entry) => `${JSON.stringify(entry)}\n`);
    let body = "";
    for (let index = encoded.length - 1; index >= 0; index -= 1) {
      const candidate = encoded[index] + body;

      if (body && Buffer.byteLength(candidate) > this.maxFileBytes) break;
      body = candidate;
    }
    const temp = `${this.filePath}.rotate`;
    await mkdir(dirname(this.filePath), { recursive: true }).catch(() => undefined);
    await writeFile(temp, body, "utf8");
    await rename(temp, this.filePath);
    this.bytesOnDisk = Buffer.byteLength(body);
  }
}
