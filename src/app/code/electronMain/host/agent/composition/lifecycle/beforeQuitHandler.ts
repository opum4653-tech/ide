/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getMainPlatformHandlers, registerBeforeQuitViaBridge } from "../../../../agentSlot/workerBridge";

let installed = false;
let disposeImpl: () => Promise<void> = async () => undefined;
let quitting = false;
let disposedForQuit = false;

export function installBeforeQuitHandler(deps: { dispose: () => Promise<void> }): void {
  if (installed) return;
  installed = true;
  if (deps.dispose) disposeImpl = deps.dispose;
  const platform = getMainPlatformHandlers();
  if (!platform.onBeforeQuit) return;
  platform.onBeforeQuit((event?: { preventDefault?: () => void }) => {
    if (disposedForQuit) return;
    if (quitting) {
      event?.preventDefault?.();
      return;
    }
    quitting = true;
    event?.preventDefault?.();
    void disposeImpl().finally(() => {
      disposedForQuit = true;
      (platform as { exit?: (code?: number) => void }).exit?.(0);
    });
  });
}

export function __resetBeforeQuitHandlerForTest(): void {
  installed = false;
  disposeImpl = async () => undefined;
  quitting = false;
  disposedForQuit = false;
}
