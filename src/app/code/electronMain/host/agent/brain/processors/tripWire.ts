/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from Mastra (`packages/core/src/agent/trip-wire.ts`):
 *  Copyright (c) 2025 Kepler Software, Inc. — Licensed under the Apache License 2.0.
 *--------------------------------------------------------------------------------------------*/

export interface TripWireOptions<TMetadata = unknown> {
  retry?: boolean;
  metadata?: TMetadata;
}

export class TripWire<TMetadata = unknown> extends Error {
  public readonly options: TripWireOptions<TMetadata>;
  public readonly processorId?: string;

  constructor(reason: string, options: TripWireOptions<TMetadata> = {}, processorId?: string) {
    super(reason);
    this.name = "TripWire";
    this.options = options;
    this.processorId = processorId;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isTripWire(value: unknown): value is TripWire {
  return (
    value instanceof TripWire ||
    (typeof value === "object" &&
      value !== null &&
      (value as { name?: unknown }).name === "TripWire" &&
      typeof (value as { message?: unknown }).message === "string")
  );
}

export class TripWireRetryTracker {
  private readonly counts = new Map<string, number>();

  constructor(private readonly maxRetries = 2) {}

  getRetryCount(sessionId: string): number {
    return this.counts.get(sessionId) ?? 0;
  }

  canRetry(sessionId: string): boolean {
    return this.getRetryCount(sessionId) < this.maxRetries;
  }

  consumeRetry(sessionId: string): number {
    const next = this.getRetryCount(sessionId) + 1;
    this.counts.set(sessionId, next);
    return next;
  }

  reset(sessionId: string): void {
    this.counts.delete(sessionId);
  }
}
