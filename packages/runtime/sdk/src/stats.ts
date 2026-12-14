/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *
 *  Per-usage metrics & local trajectory recording adapted from OpenHands SDK (MIT License).
 *--------------------------------------------------------------------------------------------*/

import { appendFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { SdkEvent } from "./events";

export interface UsageSnapshot {
  modelName: string;
  requests: number;
  errors: number;
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  costUsd: number;
  averageLatencyMs: number;
}

export class ModelUsageMetrics {
  modelName: string;
  requests = 0;
  errors = 0;
  inputTokens = 0;
  outputTokens = 0;
  cachedTokens = 0;
  costUsd = 0;
  readonly latenciesMs: number[] = [];

  constructor(modelName = "") {
    this.modelName = modelName;
  }

  recordUsage(sample: {
    inputTokens?: number;
    outputTokens?: number;
    cachedTokens?: number;
    costUsd?: number;
    latencyMs?: number;
    isError?: boolean;
    modelName?: string;
  }): void {
    if (sample.modelName) this.modelName = sample.modelName;
    this.requests += 1;
    if (sample.isError) this.errors += 1;
    this.inputTokens += Math.max(0, sample.inputTokens ?? 0);
    this.outputTokens += Math.max(0, sample.outputTokens ?? 0);
    this.cachedTokens += Math.max(0, sample.cachedTokens ?? 0);
    this.costUsd += Math.max(0, sample.costUsd ?? 0);
    if (typeof sample.latencyMs === "number" && Number.isFinite(sample.latencyMs) && sample.latencyMs >= 0) {
      this.latenciesMs.push(sample.latencyMs);
    }
  }

  merge(other: ModelUsageMetrics): void {
    this.requests += other.requests;
    this.errors += other.errors;
    this.inputTokens += other.inputTokens;
    this.outputTokens += other.outputTokens;
    this.cachedTokens += other.cachedTokens;
    this.costUsd += other.costUsd;
    this.latenciesMs.push(...other.latenciesMs);
  }

  getSnapshot(): UsageSnapshot {
    const sumLatency = this.latenciesMs.reduce((acc, v) => acc + v, 0);
    return {
      modelName: this.modelName,
      requests: this.requests,
      errors: this.errors,
      inputTokens: this.inputTokens,
      outputTokens: this.outputTokens,
      cachedTokens: this.cachedTokens,
      costUsd: this.costUsd,
      averageLatencyMs: this.latenciesMs.length > 0 ? Math.round(sumLatency / this.latenciesMs.length) : 0,
    };
  }
}

export class ConversationStats {
  private readonly usageMap = new Map<string, ModelUsageMetrics>();

  record(
    usageId: string,
    sample: Parameters<ModelUsageMetrics["recordUsage"]>[0],
  ): ModelUsageMetrics {
    let metrics = this.usageMap.get(usageId);
    if (!metrics) {
      metrics = new ModelUsageMetrics(sample.modelName ?? "");
      this.usageMap.set(usageId, metrics);
    }
    metrics.recordUsage(sample);
    return metrics;
  }

  getForUsage(usageId: string): ModelUsageMetrics | undefined {
    return this.usageMap.get(usageId);
  }

  getCombinedMetrics(): ModelUsageMetrics {
    const total = new ModelUsageMetrics();
    const models = new Set<string>();
    for (const metrics of this.usageMap.values()) {
      total.merge(metrics);
      if (metrics.modelName) models.add(metrics.modelName);
    }
    total.modelName = models.size === 1 ? ([...models][0] ?? "") : "mixed";
    return total;
  }

  toSnapshot(): Record<string, UsageSnapshot> {
    const out: Record<string, UsageSnapshot> = {};
    for (const [id, metrics] of this.usageMap.entries()) {
      out[id] = metrics.getSnapshot();
    }
    return out;
  }
}

/**
 * Records normalized `SdkEvent` entries in memory and optionally mirrors to a local JSONL file.
 */
export class TrajectoryRecorder {
  private readonly items: SdkEvent[] = [];

  constructor(private readonly jsonlFilePath?: string) {}

  record(event: SdkEvent): void {
    this.items.push(event);
    if (this.jsonlFilePath) {
      mkdirSync(dirname(this.jsonlFilePath), { recursive: true });
      appendFileSync(this.jsonlFilePath, `${JSON.stringify(event)}\n`, "utf8");
    }
  }

  events(): readonly SdkEvent[] {
    return this.items;
  }

  exportJsonl(): string {
    return this.items.map((entry) => JSON.stringify(entry)).join("\n");
  }
}
