/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { isRecoverableMainError } from "../../../bootstrap/recoverableError";

export { isRecoverableMainError };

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
