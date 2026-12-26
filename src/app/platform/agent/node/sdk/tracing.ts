/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";

export interface SdkTraceSpan {
  readonly traceId: string;
  readonly spanId: string;
  readonly name: string;
  readonly startedAt: number;
  endedAt?: number;
  durationMs?: number;
  status: "ok" | "error";
  attributes: Record<string, unknown>;
  errorMessage?: string;
}

export interface SdkTraceExporter {
  export(span: SdkTraceSpan): void;
}

export interface SdkSpanHandle {
  readonly traceId: string;
  readonly spanId: string;
  setAttribute(key: string, value: unknown): void;
  end(status?: "ok" | "error", errorMessage?: string): SdkTraceSpan;
}

export class SdkTracer {
  private readonly spans: SdkTraceSpan[] = [];
  private readonly maxRetained: number;
  private readonly exporter?: SdkTraceExporter;

  constructor(options: { exporter?: SdkTraceExporter; maxRetained?: number } = {}) {
    this.exporter = options.exporter;
    this.maxRetained = options.maxRetained ?? 200;
  }

  startSpan(name: string, attributes: Record<string, unknown> = {}, traceId = randomUUID()): SdkSpanHandle {
    const span: SdkTraceSpan = {
      traceId,
      spanId: randomUUID(),
      name,
      startedAt: Date.now(),
      status: "ok",
      attributes: { ...attributes },
    };
    let ended = false;
    return {
      traceId: span.traceId,
      spanId: span.spanId,
      setAttribute: (key, value) => {
        span.attributes[key] = value;
      },
      end: (status = "ok", errorMessage) => {
        if (ended) return span;
        ended = true;
        span.endedAt = Date.now();
        span.durationMs = Math.max(0, span.endedAt - span.startedAt);
        span.status = status;
        if (errorMessage) span.errorMessage = errorMessage;
        this.spans.push(span);
        if (this.spans.length > this.maxRetained) {
          this.spans.splice(0, this.spans.length - this.maxRetained);
        }
        try {
          this.exporter?.export(span);
        } catch {
          // Never crash agent execution due to exporter errors.
        }
        return span;
      },
    };
  }

  getSpans(): readonly SdkTraceSpan[] {
    return [...this.spans];
  }

  clear(): void {
    this.spans.length = 0;
  }
}

export function createSdkTracer(options: { exporter?: SdkTraceExporter; maxRetained?: number } = {}): SdkTracer {
  return new SdkTracer(options);
}
