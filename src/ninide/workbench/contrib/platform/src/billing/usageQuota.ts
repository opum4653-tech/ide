/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface UsageRecord {
   
  date: string;
   
  modelId: string;
   
  promptTokens: number;
   
  completionTokens: number;
   
  cost?: number;
   
  ts: number;
}

export interface UsageSummary {
   
  totalTokens: number;
   
  totalPrompt: number;
   
  totalCompletion: number;
   
  totalCost: number;
   
  count: number;
   
  byModel: Record<string, { tokens: number; cost: number; count: number }>;
   
  byDate: Record<string, { tokens: number; cost: number; count: number }>;
}

export interface QuotaConfig {
   
  period: "daily" | "monthly";
   
  tokenLimit: number;
   
  rates?: Record<string, { prompt: number; completion: number }>;
}

const STORAGE_KEY = "ninide.usage";
const QUOTA_KEY = "ninide.quota";

export function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function monthKey(): string {
  return new Date().toISOString().slice(0, 7);
}

export function estimateCost(
  modelId: string,
  promptTokens: number,
  completionTokens: number,
  rates?: Record<string, { prompt: number; completion: number }>,
): number | undefined {
  if (!rates || !rates[modelId]) return undefined;
  const r = rates[modelId];
  return (promptTokens / 1000) * r.prompt + (completionTokens / 1000) * r.completion;
}

export function loadUsage(): UsageRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? (arr as UsageRecord[]) : [];
  } catch {
    return [];
  }
}

export function recordUsage(
  records: UsageRecord[],
  entry: { modelId: string; promptTokens: number; completionTokens: number },
  config?: QuotaConfig,
): UsageRecord[] {
  const cost = estimateCost(entry.modelId, entry.promptTokens, entry.completionTokens, config?.rates);
  const record: UsageRecord = {
    date: todayKey(),
    modelId: entry.modelId,
    promptTokens: entry.promptTokens,
    completionTokens: entry.completionTokens,
    cost,
    ts: Date.now(),
  };
  const next = [...records, record];
  saveUsage(next);
  return next;
}

function saveUsage(records: UsageRecord[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
  } catch {
     
  }
}

export function clearUsage(): UsageRecord[] {
  saveUsage([]);
  return [];
}

export function summarizeUsage(records: UsageRecord[], dateFilter?: { from: string; to: string }): UsageSummary {
  const filtered = dateFilter
    ? records.filter((r) => r.date >= dateFilter.from && r.date <= dateFilter.to)
    : records;
  const byModel: Record<string, { tokens: number; cost: number; count: number }> = {};
  const byDate: Record<string, { tokens: number; cost: number; count: number }> = {};
  let totalPrompt = 0;
  let totalCompletion = 0;
  let totalCost = 0;
  for (const r of filtered) {
    const tokens = r.promptTokens + r.completionTokens;
    totalPrompt += r.promptTokens;
    totalCompletion += r.completionTokens;
    totalCost += r.cost ?? 0;
    if (!byModel[r.modelId]) byModel[r.modelId] = { tokens: 0, cost: 0, count: 0 };
    byModel[r.modelId].tokens += tokens;
    byModel[r.modelId].cost += r.cost ?? 0;
    byModel[r.modelId].count += 1;
    if (!byDate[r.date]) byDate[r.date] = { tokens: 0, cost: 0, count: 0 };
    byDate[r.date].tokens += tokens;
    byDate[r.date].cost += r.cost ?? 0;
    byDate[r.date].count += 1;
  }
  return {
    totalTokens: totalPrompt + totalCompletion,
    totalPrompt,
    totalCompletion,
    totalCost,
    count: filtered.length,
    byModel,
    byDate,
  };
}

export function checkQuota(records: UsageRecord[], config: QuotaConfig): {
  used: number;
  limit: number;
  pct: number;
  exceeded: boolean;
  nearLimit: boolean;
} {
  const key = config.period === "daily" ? todayKey() : monthKey();
  const periodRecords = records.filter((r) =>
    config.period === "daily" ? r.date === key : r.date.startsWith(key),
  );
  const used = periodRecords.reduce((s, r) => s + r.promptTokens + r.completionTokens, 0);
  const pct = config.tokenLimit > 0 ? used / config.tokenLimit : 0;
  return {
    used,
    limit: config.tokenLimit,
    pct: Math.round(pct * 100),
    exceeded: config.tokenLimit > 0 && used >= config.tokenLimit,
    nearLimit: pct >= 0.8 && pct < 1,
  };
}

export function loadQuotaConfig(): QuotaConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(QUOTA_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as QuotaConfig;
  } catch {
    return null;
  }
}

export function saveQuotaConfig(config: QuotaConfig): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(QUOTA_KEY, JSON.stringify(config));
  } catch {
     
  }
}
