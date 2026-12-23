/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { generateTraceId, isLogLevel, redactText, type LogContext, type LogLevel } from "@app/logging-shared";

export type { LogContext, LogLevel };

const LEVEL_RANK: Record<LogLevel, number> = {
  trace: 10,
  debug: 20,
  info: 30,
  warn: 40,
  error: 50,
  fatal: 60,
};

const REDACT_KEYS = new Set(["text", "prompt", "apiKey", "token", "secret"]);

export interface MainLogger {
  readonly level: LogLevel;
  trace(objOrMsg: unknown, msg?: string, ...args: unknown[]): void;
  debug(objOrMsg: unknown, msg?: string, ...args: unknown[]): void;
  info(objOrMsg: unknown, msg?: string, ...args: unknown[]): void;
  warn(objOrMsg: unknown, msg?: string, ...args: unknown[]): void;
  error(objOrMsg: unknown, msg?: string, ...args: unknown[]): void;
  fatal(objOrMsg: unknown, msg?: string, ...args: unknown[]): void;
  child(bindings: LogContext): MainLogger;
  flush(): void;
}

interface RollingWriter {
  writeLine(line: string): void;
  flush(): void;
}

let defaultLogFilePath: string | null = null;
const activeWriters = new Set<RollingWriter>();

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

function parseSizeBytes(raw: string | undefined): number {
  if (!raw) return 10 * 1024 * 1024;
  const m = /^(\d+(?:\.\d+)?)\s*([kmg])?b?$/i.exec(raw.trim());
  if (!m) return 10 * 1024 * 1024;
  const n = Number(m[1]);
  const unit = (m[2] ?? "").toLowerCase();
  if (unit === "k") return Math.floor(n * 1024);
  if (unit === "m") return Math.floor(n * 1024 * 1024);
  if (unit === "g") return Math.floor(n * 1024 * 1024 * 1024);
  return Math.floor(n);
}

function cleanContext(context: LogContext): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(context)) {
    if (value === undefined) continue;
    out[key] = REDACT_KEYS.has(key) ? "[REDACTED]" : value;
  }
  return out;
}

function redactObject(value: unknown, depth = 0): unknown {
  if (depth > 5 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => redactObject(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = REDACT_KEYS.has(k) ? "[REDACTED]" : redactObject(v, depth + 1);
  }
  return out;
}

function createRollingWriter(filePath: string, maxBytes: number, maxFiles: number): RollingWriter {
  const count = Math.max(1, maxFiles);
  const ensureDir = () => {
    try {
      mkdirSync(dirname(filePath), { recursive: true });
    } catch {
      // ignore directory errors
    }
  };
  const rotateIfNeeded = () => {
    try {
      if (!existsSync(filePath)) return;
      const st = statSync(filePath);
      if (st.size < maxBytes) return;
      for (let i = count - 1; i >= 1; i -= 1) {
        const src = i === 1 ? filePath : `${filePath}.${i}`;
        const dst = `${filePath}.${i + 1}`;
        if (existsSync(src)) {
          try {
            renameSync(src, dst);
          } catch {
            // ignore rotation errors
          }
        }
      }
    } catch {
      // ignore stat errors
    }
  };
  return {
    writeLine(line: string): void {
      try {
        ensureDir();
        rotateIfNeeded();
        appendFileSync(filePath, line, "utf8");
      } catch {
        // never crash main process on log write failure
      }
    },
    flush(): void {
      // synchronous appendFileSync writes immediately
    },
  };
}

function createLoggerInstance(
  level: LogLevel,
  base: Record<string, unknown>,
  writer: RollingWriter | null,
): MainLogger {
  const minRank = LEVEL_RANK[level];
  const emit = (method: LogLevel, objOrMsg: unknown, msg?: string): void => {
    if (LEVEL_RANK[method] < minRank) return;
    let payload: Record<string, unknown> = {
      level: method,
      time: new Date().toISOString(),
      ...base,
    };
    if (typeof objOrMsg === "string") {
      payload.msg = objOrMsg;
    } else if (objOrMsg instanceof Error) {
      payload.err = { message: objOrMsg.message, stack: objOrMsg.stack, name: objOrMsg.name };
      if (msg) payload.msg = msg;
    } else if (objOrMsg && typeof objOrMsg === "object") {
      payload = { ...payload, ...(redactObject(objOrMsg) as Record<string, unknown>) };
      if (msg) payload.msg = msg;
    } else if (msg) {
      payload.msg = msg;
    }
    const line = JSON.stringify(payload) + "\n";
    try {
      process.stdout.write(line);
    } catch {
      // ignore closed stdout pipe
    }
    writer?.writeLine(line);
  };

  return {
    level,
    trace: (o, m) => emit("trace", o, m),
    debug: (o, m) => emit("debug", o, m),
    info: (o, m) => emit("info", o, m),
    warn: (o, m) => emit("warn", o, m),
    error: (o, m) => emit("error", o, m),
    fatal: (o, m) => emit("fatal", o, m),
    child: (bindings) => createLoggerInstance(level, { ...base, ...cleanContext(bindings) }, writer),
    flush: () => writer?.flush(),
  };
}

export function flushMainLoggers(): void {
  for (const w of activeWriters) {
    try {
      w.flush();
    } catch {
      // ignore
    }
  }
}

export function createMainLogger(options: CreateMainLoggerOptions = {}): MainLogger {
  const level = levelFor(options);
  const filePath = options.filePath ?? defaultLogFilePath;
  let writer: RollingWriter | null = null;
  if (filePath) {
    writer = createRollingWriter(filePath, parseSizeBytes(options.size), options.maxFiles ?? 5);
    activeWriters.add(writer);
  }
  const base: Record<string, unknown> = {
    service: options.serviceName ?? "app-main",
    ...(options.name ? { name: options.name } : {}),
    ...cleanContext(options.baseContext ?? {}),
  };
  return createLoggerInstance(level, base, writer);
}

export function withContext(parent: MainLogger, context: LogContext): MainLogger {
  return parent.child(cleanContext(context));
}

export function ensureTrace(context: LogContext): LogContext & { traceId: string } {
  return { ...context, traceId: context.traceId ?? generateTraceId() };
}

export { redactText };
