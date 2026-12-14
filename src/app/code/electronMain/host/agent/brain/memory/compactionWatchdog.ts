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

export interface ScaledCompactionOptions<T> {
  maxRetries?: number;
  scalingFactor?: number;
  initialMaxChars?: number;
  minProgressRatio?: number;
  keepFirstCount?: number;
  totalItems?: number;
  scopeKey?: string;
  timeoutMs?: number;
  fallbackValue?: T;
}

/**
 * Exponential scaling retry guard adapted from OpenHands `LLMSummarizingCondenser`:
 * retries oversized summarization requests at 0.8x budget per attempt until success or ceiling.
 */
export async function runScaledCompaction<T>(
  operation: (maxCharsPerEvent: number, attempt: number, signal: AbortSignal) => Promise<T>,
  options: ScaledCompactionOptions<T> = {},
): Promise<{ ok: boolean; attempts: number; timedOut: boolean; value?: T; error?: string }> {
  const maxRetries = Math.max(1, options.maxRetries ?? 5);
  const scalingFactor = Math.min(0.95, Math.max(0.25, options.scalingFactor ?? 0.8));
  let budget = Math.max(400, options.initialMaxChars ?? 8_000);

  if (
    typeof options.totalItems === "number" &&
    typeof options.keepFirstCount === "number" &&
    typeof options.minProgressRatio === "number" &&
    options.totalItems > 0
  ) {
    const compressible = Math.max(0, options.totalItems - options.keepFirstCount);
    const ratio = compressible / options.totalItems;
    if (ratio < options.minProgressRatio) {
      return {
        ok: false,
        attempts: 0,
        timedOut: false,
        ...(options.fallbackValue !== undefined ? { value: options.fallbackValue } : {}),
        error: `Insufficient compressible items (${ratio.toFixed(2)} < ${options.minProgressRatio})`,
      };
    }
  }

  let lastError: string | undefined;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    const bounded = await runBoundedCompaction(
      (signal) => operation(Math.round(budget), attempt, signal),
      {
        timeoutMs: options.timeoutMs,
        scopeKey: options.scopeKey,
      },
    );
    if (bounded.ok) {
      return { ok: true, attempts: attempt, timedOut: false, value: bounded.value };
    }
    lastError = bounded.error;
    if (bounded.timedOut) {
      return {
        ok: false,
        attempts: attempt,
        timedOut: true,
        ...(options.fallbackValue !== undefined ? { value: options.fallbackValue } : {}),
        error: lastError,
      };
    }
    budget = Math.max(250, budget * scalingFactor);
  }

  return {
    ok: false,
    attempts: maxRetries,
    timedOut: false,
    ...(options.fallbackValue !== undefined ? { value: options.fallbackValue } : {}),
    error: lastError ?? "Scaled compaction exhausted retries",
  };
}
