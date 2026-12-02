/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type LifecycleKind = "init" | "dispose" | "preset" | "profile" | "reload";

export const LIFECYCLE_TIMEOUT_MS = 30_000;
export const LIFECYCLE_INIT_TIMEOUT_MS = 5 * 60 * 1000;
export const LIFECYCLE_LEGACY_TIMEOUT_MS = 5_000;

export class LifecycleTimeout extends Error {
  readonly kind: LifecycleKind;
  readonly opName: string;
  readonly timeoutMs: number;
  constructor(kind: LifecycleKind, opName: string, timeoutMs: number) {
    super(`lifecycle timeout: ${kind}/${opName} did not settle within ${timeoutMs}ms`);
    this.name = "LifecycleTimeout";
    this.kind = kind;
    this.opName = opName;
    this.timeoutMs = timeoutMs;
  }
}

function defaultTimeoutForKind(kind: LifecycleKind): number {
  return kind === "init" ? LIFECYCLE_INIT_TIMEOUT_MS : LIFECYCLE_TIMEOUT_MS;
}

const lifecycleTails: Record<LifecycleKind, Promise<void>> = {
  init: Promise.resolve(),
  dispose: Promise.resolve(),
  preset: Promise.resolve(),
  profile: Promise.resolve(),
  reload: Promise.resolve(),
};

export function enqueueLifecycleByKind<T>(
  kind: LifecycleKind,
  operation: () => Promise<T>,
  timeoutMs: number = defaultTimeoutForKind(kind),
): Promise<T> {
  const opName = operation.name || "<anonymous>";
  const previous = lifecycleTails[kind];
  const timeoutPromise = new Promise<never>((_, reject) => {
    const handle = setTimeout(() => reject(new LifecycleTimeout(kind, opName, timeoutMs)), timeoutMs);
    if (typeof handle.unref === "function") handle.unref();
  });
  const run = previous.then(
    () => Promise.race([operation(), timeoutPromise]),
    () => Promise.race([operation(), timeoutPromise]),
  );
  lifecycleTails[kind] = run.then(() => undefined, () => undefined);
  return run;
}

/**
 * @deprecated prefer `enqueueLifecycleByKind`. Retained so external callers
 * (e.g. legacy plugins) can still enqueue without choosing a kind; such
 * callers get routed to the `reload` queue with the 5s plugin-compat timeout.
 */
export function enqueueLifecycle<T>(operation: () => Promise<T>): Promise<T> {
  return enqueueLifecycleByKind("reload", operation, LIFECYCLE_LEGACY_TIMEOUT_MS);
}

export async function flushLifecycleTails(): Promise<void> {
  await Promise.all(Object.values(lifecycleTails));
}

export function resetLifecycleTailsForTests(): void {
  (Object.keys(lifecycleTails) as LifecycleKind[]).forEach((kind) => {
    lifecycleTails[kind] = Promise.resolve();
  });
}
