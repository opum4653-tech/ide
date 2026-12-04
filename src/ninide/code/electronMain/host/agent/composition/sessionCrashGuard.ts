/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

const RECOVERABLE_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "EPIPE",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "ERR_STREAM_DESTROYED",
  "ERR_IPC_CHANNEL_CLOSED",
  "SQLITE_BUSY",
  "ENOENT",
  "EACCES",
  "EPERM",
  "ABORT_ERR",
]);

/**
 * Returns true if an error is a recoverable I/O, network, stream, or abort failure
 * that should be contained to the failing operation rather than crashing the IDE.
 */
export function isRecoverableMainError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const record = err as { code?: unknown; name?: unknown; message?: unknown };
  if (typeof record.code === "string" && RECOVERABLE_CODES.has(record.code)) return true;
  if (record.name === "AbortError") return true;
  const msg = typeof record.message === "string" ? record.message : "";
  return /ECONNRESET|EPIPE|ERR_STREAM_DESTROYED|aborted|socket hang up|SQLITE_BUSY/i.test(msg);
}

/**
 * Isolates unexpected errors inside a session turn so one failing chat never
 * destabilizes other active sessions or the Electron main process.
 */
export async function runSessionTurnSafe<T>(
  sessionId: string | undefined,
  emitRendererEvent: (channel: string, payload: unknown) => void,
  fn: () => Promise<T>,
): Promise<T | undefined> {
  try {
    return await fn();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    emitRendererEvent("pi://turn-error", {
      sessionId,
      kind: "session-crash-contained",
      message,
    });
    return undefined;
  }
}
