/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { createMainLogger } from "@app/loggingMain";
import { beginDiagnosticSpan, endDiagnosticSpan, recordDiagnostic } from "../diagnostics/flightRecorder";
import { assertMainFrameSender } from "./senderValidation";

const log = createMainLogger({ name: "ipc-wrap" });
let boundWindowGetter: (() => BrowserWindow | null) | null = null;

export function bindWrapWindowGetter(getWindow: () => BrowserWindow | null): void {
  boundWindowGetter = getWindow;
}

export type WrappedHandler<TArgs, TResult> = (
  event: IpcMainInvokeEvent,
  args: TArgs,
) => Promise<TResult> | TResult;

export function wrapIpcHandler<TArgs = unknown, TResult = unknown>(
  channel: string,
  fn: WrappedHandler<TArgs, TResult>,
): void {
  ipcMain.handle(channel, async (event, args) => {
    const spanId = beginDiagnosticSpan(`ipc:${channel}`);
    try {
      if (!boundWindowGetter) {
        throw new Error(`IPC sender guard not bound for channel '${channel}'`);
      }
      assertMainFrameSender(event, boundWindowGetter, channel);
      const res = await fn(event, args as TArgs);
      endDiagnosticSpan(spanId, { warnThresholdMs: 3_000, category: "ipc" });
      return res;
    } catch (error) {
      endDiagnosticSpan(spanId, { error, category: "ipc" });
      const message = error instanceof Error ? error.message : String(error);
      recordDiagnostic({
        level: "error",
        category: "ipc",
        message: `ipc:${channel} failed: ${message}`,
        stack: error instanceof Error ? error.stack : undefined,
      });
      log.error(`ipc:${channel} handler failed: ${message}`);
      throw error;
    }
  });
}
