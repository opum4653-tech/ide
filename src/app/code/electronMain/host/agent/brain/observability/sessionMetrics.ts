/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type MetricsUsageCategory = "main" | "subagent" | "compaction" | "inline";

export interface TurnUsageSample {
  sessionId: string;
  category?: MetricsUsageCategory;
  modelId?: string;
  promptTokens?: number;
  completionTokens?: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  costUsd?: number;
  latencyMs?: number;
}

export interface SessionMetricsBucket {
  promptTokens: number;
  completionTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  totalLatencyMs: number;
  turnCount: number;
}

export interface SessionMetricsSnapshot {
  sessionId: string;
  modelId?: string;
  totals: SessionMetricsBucket;
  byCategory: Partial<Record<MetricsUsageCategory, SessionMetricsBucket>>;
  cacheHitRatio: number;
  updatedAt: number;
}

const MAX_TRACKED_SESSIONS = 256;
const metricsBySession = new Map<string, SessionMetricsSnapshot>();

function emptyBucket(): SessionMetricsBucket {
  return {
    promptTokens: 0,
    completionTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: 0,
    totalLatencyMs: 0,
    turnCount: 0,
  };
}

function addSampleToBucket(bucket: SessionMetricsBucket, sample: TurnUsageSample): void {
  if (typeof sample.promptTokens === "number" && sample.promptTokens > 0) bucket.promptTokens += sample.promptTokens;
  if (typeof sample.completionTokens === "number" && sample.completionTokens > 0) bucket.completionTokens += sample.completionTokens;
  if (typeof sample.cacheReadTokens === "number" && sample.cacheReadTokens > 0) bucket.cacheReadTokens += sample.cacheReadTokens;
  if (typeof sample.cacheWriteTokens === "number" && sample.cacheWriteTokens > 0) bucket.cacheWriteTokens += sample.cacheWriteTokens;
  if (typeof sample.costUsd === "number" && sample.costUsd > 0) bucket.costUsd += sample.costUsd;
  if (typeof sample.latencyMs === "number" && sample.latencyMs >= 0) bucket.totalLatencyMs += sample.latencyMs;
  bucket.turnCount += 1;
}

/**
 * Per-session usage, cache-read hit ratio, cost, and latency ledger adapted from OpenHands `ConversationStats`.
 */
export function recordSessionUsageSample(sample: TurnUsageSample): SessionMetricsSnapshot {
  const sid = sample.sessionId.trim() || "default";
  let current = metricsBySession.get(sid);
  if (!current) {
    if (metricsBySession.size >= MAX_TRACKED_SESSIONS) {
      const oldestKey = metricsBySession.keys().next().value;
      if (oldestKey !== undefined) metricsBySession.delete(oldestKey);
    }
    current = {
      sessionId: sid,
      ...(sample.modelId ? { modelId: sample.modelId } : {}),
      totals: emptyBucket(),
      byCategory: {},
      cacheHitRatio: 0,
      updatedAt: Date.now(),
    };
    metricsBySession.set(sid, current);
  }
  if (sample.modelId) current.modelId = sample.modelId;

  const category: MetricsUsageCategory = sample.category ?? "main";
  const catBucket = current.byCategory[category] ?? emptyBucket();
  addSampleToBucket(catBucket, sample);
  current.byCategory[category] = catBucket;
  addSampleToBucket(current.totals, sample);

  const totalInput = current.totals.promptTokens + current.totals.cacheReadTokens;
  current.cacheHitRatio = totalInput > 0 ? Number((current.totals.cacheReadTokens / totalInput).toFixed(4)) : 0;
  current.updatedAt = Date.now();
  return current;
}

export function getSessionMetricsSnapshot(sessionId: string): SessionMetricsSnapshot | undefined {
  return metricsBySession.get(sessionId);
}

export function resetSessionMetricsForTests(sessionId?: string): void {
  if (sessionId) {
    metricsBySession.delete(sessionId);
    return;
  }
  metricsBySession.clear();
}
