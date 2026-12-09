/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from OpenClaw (`compaction-watchdog.ts`):
 *  Licensed under the MIT License.
 *--------------------------------------------------------------------------------------------*/

export const COMPACTION_WATCHDOG_TIMEOUT_MS = 15_000;
export const COMPACTION_COOLDOWN_MS = 20_000;

const lastCompactedAtByScope = new Map<string, number>();

export function markCompactionCompleted(scopeKey: string, now = Date.now()): void {
  if (!scopeKey.trim()) return;
  lastCompactedAtByScope.set(scopeKey, now);
}

export function shouldSkipRedundantCompaction(
  scopeKey: string,
  cooldownMs = COMPACTION_COOLDOWN_MS,
  now = Date.now(),
): boolean {
  const prev = lastCompactedAtByScope.get(scopeKey);
  return prev !== undefined && now - prev < cooldownMs;
}

export function resetCompactionWatchdogForTests(): void {
  lastCompactedAtByScope.clear();
}

export async function runBoundedCompaction<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: { timeoutMs?: number; scopeKey?: string; fallbackValue?: T } = {},
): Promise<{ ok: boolean; timedOut: boolean; value?: T; error?: string }> {
  const timeoutMs = Math.max(250, options.timeoutMs ?? COMPACTION_WATCHDOG_TIMEOUT_MS);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<{ timedOut: true }>((resolveTimeout) => {
    timer = setTimeout(() => {
      controller.abort(new Error(`Compaction watchdog timed out after ${timeoutMs}ms`));
      resolveTimeout({ timedOut: true });
    }, timeoutMs);
  });

  try {
    const race = await Promise.race([
      operation(controller.signal).then((value) => ({ timedOut: false as const, value })),
      timeoutPromise,
    ]);
    if (race.timedOut) {
      return {
        ok: false,
        timedOut: true,
        ...(options.fallbackValue !== undefined ? { value: options.fallbackValue } : {}),
        error: `Compaction exceeded ${timeoutMs}ms ceiling`,
      };
    }
    if (options.scopeKey) {
      markCompactionCompleted(options.scopeKey);
    }
    return { ok: true, timedOut: false, value: race.value };
  } catch (err) {
    return {
      ok: false,
      timedOut: false,
      ...(options.fallbackValue !== undefined ? { value: options.fallbackValue } : {}),
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
