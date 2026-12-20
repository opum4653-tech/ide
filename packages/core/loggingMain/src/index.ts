/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/// <reference path="./modules.d.ts" />

import pino, { type Logger as PinoLogger } from "pino";
import { PassThrough } from "node:stream";
import { createRequire } from "node:module";
import { generateTraceId, isLogLevel, redactText, type LogContext, type LogLevel } from "@app/logging-shared";

export type { LogContext, LogLevel };
export type MainLogger = PinoLogger;

type PinoRollFn = (options: {
  file: string;
  size?: string | number;
  limit?: { count?: number };
  mkdir?: boolean;
}) => Promise<pino.DestinationStream>;

let defaultLogFilePath: string | null = null;
const activeRollStreams = new Set<{ flushSync?: () => void; end?: () => void }>();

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
  const environmentLevel = process.env.APP_LOG_LEVEL;
  if (isLogLevel(environmentLevel)) return environmentLevel;
  return process.env.NODE_ENV === "production" ? "info" : "debug";
}

function cleanContext(context: LogContext): Record<string, unknown> {
  return Object.fromEntries(Object.entries(context).filter(([, value]) => value !== undefined));
}

function createRollingStream(filePath: string, size: string, maxFiles: number): pino.DestinationStream {
  const bridge = new PassThrough();
  const req = createRequire(import.meta.url);
  let loaded: PinoRollFn | null = null;
  try {
    const mod = req("pino-roll") as PinoRollFn | { default?: PinoRollFn };
    loaded = typeof mod === "function" ? mod : mod.default ?? null;
  } catch {
    loaded = null;
  }
  const initPromise = loaded
    ? loaded({
        file: filePath,
        size,
        limit: { count: Math.max(1, maxFiles) },
        mkdir: true,
      })
    : import("pino-roll").then((mod) => {
        const fn = (typeof mod === "function" ? mod : (mod as { default?: PinoRollFn }).default) as PinoRollFn;
        return fn({
          file: filePath,
          size,
          limit: { count: Math.max(1, maxFiles) },
          mkdir: true,
        });
      });
  void initPromise
    .then((dest) => {
      activeRollStreams.add(dest as unknown as { flushSync?: () => void; end?: () => void });
      bridge.pipe(dest as unknown as NodeJS.WritableStream);
    })
    .catch((err) => {
      process.stderr.write(`[loggingMain] pino-roll init failed for ${filePath}: ${String(err)}\n`);
      bridge.destroy();
    });
  return bridge;
}

export function flushMainLoggers(): void {
  for (const s of activeRollStreams) {
    try {
      s.flushSync?.();
    } catch {
      // ignore flush errors on closing streams
    }
  }
}

export function createMainLogger(options: CreateMainLoggerOptions = {}): MainLogger {
  const level = levelFor(options);
  const destinations: Array<{ level: LogLevel; stream: pino.DestinationStream }> = [
    { level, stream: process.stdout },
  ];
  const filePath = options.filePath ?? defaultLogFilePath;
  if (filePath) {
    const stream = createRollingStream(
      filePath,
      options.size ?? "10m",
      options.maxFiles ?? 5,
    );
    destinations.push({ level, stream });
  }
  const stream = pino.multistream(destinations);
  return pino({
    level,
    ...(options.name ? { name: options.name } : {}),
    base: { service: options.serviceName ?? "app-main", ...cleanContext(options.baseContext ?? {}) },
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
