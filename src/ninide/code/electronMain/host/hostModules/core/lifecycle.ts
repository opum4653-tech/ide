/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

let lifecycleTail: Promise<void> = Promise.resolve();
let initialisationPromise: Promise<void> | null = null;

export function enqueueLifecycle<T>(operation: () => Promise<T>): Promise<T> {
  const run = lifecycleTail.then(operation, operation);
  lifecycleTail = run.then(() => undefined, () => undefined);
  return run;
}

export function getInitialisationPromise(): Promise<void> | null {
  return initialisationPromise;
}

export function setInitialisationPromise(promise: Promise<void> | null): void {
  initialisationPromise = promise;
}
