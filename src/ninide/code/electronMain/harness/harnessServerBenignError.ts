/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function isBenignSocketClose(error: unknown): boolean {
  if (!error) return false;
  const code = (error as { code?: string }).code;
  if (code === "EPIPE" || code === "ERR_STREAM_WRITE_AFTER_END") return true;
  const message = String((error as { message?: string }).message ?? "");
  return /EPIPE|socket hang up|write after end|WebSocket is not open/i.test(message);
}
