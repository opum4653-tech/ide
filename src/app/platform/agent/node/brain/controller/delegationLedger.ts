/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *
 *  Adapted from ByteDance DeerFlow (`deerflow/agents/middlewares/delegation_ledger.py` & `subagents/capacity.py`):
 *  Copyright (c) 2025 ByteDance Ltd. and/or its affiliates — MIT License.
 *--------------------------------------------------------------------------------------------*/

import { LRUCache } from "lru-cache";
import { scrubSecretsFromText } from "../../tools/guard/security/secretScrubber";

export interface DelegationRecord {
  id: string;
  sessionId: string;
  role: string;
  goal: string;
  status: "running" | "completed" | "failed" | "cancelled";
  startedAt: number;
  finishedAt?: number;
  tokensUsed?: number;
  error?: string;
}

export class DelegationLedger {
  private readonly records = new LRUCache<string, DelegationRecord>({ max: 512 });
  private readonly maxConcurrentPerSession: number;
  private readonly maxTotalPerRun: number;
  private readonly maxDepth: number;

  constructor(options: { maxConcurrentPerSession?: number; maxTotalPerRun?: number; maxDepth?: number } = {}) {
    this.maxConcurrentPerSession = options.maxConcurrentPerSession ?? 4;
    this.maxTotalPerRun = options.maxTotalPerRun ?? 24;
    this.maxDepth = options.maxDepth ?? 3;
  }

  canDelegateAtDepth(depth: number): { allowed: true } | { allowed: false; reason: string } {
    if (depth > this.maxDepth) {
      return {
        allowed: false,
        reason: `Subagent delegation depth exceeded (${depth} > ${this.maxDepth})`,
      };
    }
    return { allowed: true };
  }

  canAcquire(sessionId: string): { allowed: true } | { allowed: false; reason: string } {
    const all = [...this.records.values()].filter((r) => r.sessionId === sessionId);
    const running = all.filter((r) => r.status === "running").length;
    if (running >= this.maxConcurrentPerSession) {
      return {
        allowed: false,
        reason: `Subagent concurrency limit reached (${running}/${this.maxConcurrentPerSession} active)`,
      };
    }
    if (all.length >= this.maxTotalPerRun) {
      return {
        allowed: false,
        reason: `Subagent total per-session budget reached (${all.length}/${this.maxTotalPerRun})`,
      };
    }
    return { allowed: true };
  }

  start(input: { id: string; sessionId: string; role: string; goal: string }): DelegationRecord {
    const check = this.canAcquire(input.sessionId);
    if (!check.allowed) {
      throw new Error(check.reason);
    }
    const rec: DelegationRecord = {
      id: input.id,
      sessionId: input.sessionId,
      role: input.role,
      goal: input.goal.slice(0, 240),
      status: "running",
      startedAt: Date.now(),
    };
    this.records.set(rec.id, rec);
    return rec;
  }

  finish(id: string, outcome: { status: "completed" | "failed" | "cancelled"; tokensUsed?: number; error?: string }): void {
    const rec = this.records.get(id);
    if (!rec) return;
    rec.status = outcome.status;
    rec.finishedAt = Date.now();
    if (typeof outcome.tokensUsed === "number") rec.tokensUsed = outcome.tokensUsed;
    if (outcome.error) rec.error = scrubSecretsFromText(outcome.error).text.slice(0, 240);
  }

  clearSession(sessionId: string): void {
    for (const [k, v] of this.records.entries()) {
      if (v.sessionId === sessionId) {
        this.records.delete(k);
      }
    }
  }

  dispose(): void {
    this.records.clear();
  }

  summary(sessionId: string): {
    running: number;
    completed: number;
    failed: number;
    cancelled: number;
    totalTokens: number;
  } {
    let running = 0;
    let completed = 0;
    let failed = 0;
    let cancelled = 0;
    let totalTokens = 0;
    for (const r of this.records.values()) {
      if (r.sessionId !== sessionId) continue;
      if (r.status === "running") running += 1;
      else if (r.status === "completed") completed += 1;
      else if (r.status === "failed") failed += 1;
      else cancelled += 1;
      totalTokens += r.tokensUsed ?? 0;
    }
    return { running, completed, failed, cancelled, totalTokens };
  }
}
