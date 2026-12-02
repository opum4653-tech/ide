/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import pino, { type Logger as PinoLogger } from "pino";
import { Writable } from "node:stream";
import { createWriteStream, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { generateTraceId, isLogLevel, redactText, type LogContext, type LogLevel } from "@ninide/logging-shared";

export type { LogContext, LogLevel };
export type MainLogger = PinoLogger;

let defaultLogFilePath: string | null = null;

export function setDefaultLogFile(filePath: string | null): void {
  defaultLogFilePath = filePath;
}

export interface CreateMainLoggerOptions {
  filePath?: string;
  level?: LogLevel;
  devMode?: boolean;
  serviceName?: string;
   
  name?: string;
  baseContext?: LogContext;
   
  size?: string;
   
  maxFiles?: number;
}

function levelFor(options: CreateMainLoggerOptions): LogLevel {
  if (options.level && isLogLevel(options.level)) return options.level;
  const environmentLevel = process.env.NINIDE_LOG_LEVEL;
  if (isLogLevel(environmentLevel)) return environmentLevel;
  return process.env.NODE_ENV === "production" ? "info" : "debug";
}

function cleanContext(context: LogContext): Record<string, unknown> {
  return Object.fromEntries(Object.entries(context).filter(([, value]) => value !== undefined));
}

function parseSize(value: string): number {
  const match = /^(\d+(?:\.\d+)?)([kmg]?)$/i.exec(value.trim());
  if (!match) return 10 * 1024 * 1024;
  const n = Number(match[1]);
  const unit = (match[2] ?? "b").toLowerCase();
  if (unit === "k") return Math.floor(n * 1024);
  if (unit === "m") return Math.floor(n * 1024 * 1024);
  if (unit === "g") return Math.floor(n * 1024 * 1024 * 1024);
  return Math.floor(n);
}

function createRollingFileStream(filePath: string, maxBytes: number, maxFiles: number): Writable {
  let currentBytes = 0;
  try { currentBytes = statSync(filePath).size; } catch {   }

  let stream: NodeJS.WritableStream = createWriteStream(filePath, { flags: "a" });

  function rotate(): void {
    try { (stream as unknown as { end?: () => void }).end?.(); } catch {   }
    for (let index = maxFiles - 1; index >= 1; index -= 1) {
      const oldPath = `${filePath}.${index}`;
      const newPath = `${filePath}.${index + 1}`;
      if (existsSync(oldPath)) {
        try { renameSync(oldPath, newPath); } catch {   }
      }
    }
    if (existsSync(filePath)) {
      try { renameSync(filePath, `${filePath}.1`); } catch {   }
    }
    stream = createWriteStream(filePath, { flags: "a" });
    currentBytes = 0;
  }

  return new Writable({
    decodeStrings: false,
    write(chunk: Buffer | string, _encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
      const text = typeof chunk === "string" ? chunk : chunk.toString("utf8");
      currentBytes += Buffer.byteLength(text);
      if (currentBytes >= maxBytes) {
        rotate();
      }
      stream.write(text, (error?: Error | null) => callback(error ?? null));
    },
    final(callback: (error?: Error | null) => void): void {
      try { (stream as unknown as { end?: () => void }).end?.(); } catch {   }
      callback();
    },
  });
}

export function createMainLogger(options: CreateMainLoggerOptions = {}): MainLogger {
  const level = levelFor(options);
  const destinations: Array<{ level: LogLevel; stream: NodeJS.WritableStream }> = [{ level, stream: process.stdout }];
  const filePath = options.filePath ?? defaultLogFilePath;
  if (filePath) {

    if (!existsSync(filePath)) {
      try { mkdirSync(dirname(filePath), { recursive: true }); } catch {   }
    }
    const stream = createRollingFileStream(
      filePath,
      parseSize(options.size ?? "10m"),
      options.maxFiles ?? 5,
    );
    destinations.push({ level, stream });
  }
  const stream = pino.multistream(destinations);
  return pino({
    level,
    base: { service: options.serviceName ?? "ninide-main", ...cleanContext(options.baseContext ?? {}) },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: { paths: ["text", "prompt", "apiKey", "token", "secret"], censor: "[REDACTED]" },
    formatters: { level: (label) => ({ level: label }) },
  }, stream);
}

export function withContext(parent: MainLogger, context: LogContext): MainLogger {
  return parent.child(cleanContext(context));
}

export function ensureTrace(context: LogContext): LogContext & { traceId: string } {
  return { ...context, traceId: context.traceId ?? generateTraceId() };
}

export { redactText };
