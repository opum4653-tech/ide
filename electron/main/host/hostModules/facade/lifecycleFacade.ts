/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { enqueueLifecycle as enqueueLifecycleImpl } from "../lifecycle";
import { paginateHistoryEntries as paginateHistoryEntriesImpl } from "../pagination";

export const lifecycleAppendQueues = new Map<string, Promise<void>>();

export function buildLifecycleFacade() {
  return {
    enqueueLifecycle: <T>(operation: () => Promise<T>) => enqueueLifecycleImpl(operation),
    paginateHistoryEntries: (...args: Parameters<typeof paginateHistoryEntriesImpl>) =>
      paginateHistoryEntriesImpl(...args),
    publicQueueItems: <T>(_activeSession: unknown) => [] as readonly unknown[],
  };
}
