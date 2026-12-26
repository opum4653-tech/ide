/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { beforeEach, describe, expect, it } from "vitest";
import { analyzeShellCommandAst } from "../../../node/tools/guard/security/shellAstGuard";
import { scrubSecretsFromValue } from "../../../node/tools/guard/security/secretScrubber";
import { runScaledCompaction, resetCompactionWatchdogForTests } from "../../../node/brain/memory/compactionWatchdog";
import {
  getSessionMetricsSnapshot,
  recordSessionUsageSample,
  resetSessionMetricsForTests,
} from "../../../node/brain/observability/sessionMetrics";

describe("OpenHands SDK Parity on Unified Brain", () => {
  beforeEach(() => {
    resetCompactionWatchdogForTests();
    resetSessionMetricsForTests();
  });

  it("blocks POSIX split long-flag recursive deletes and end-of-options root targets in shellAstGuard", async () => {
    const longFlag = await analyzeShellCommandAst("rm --recursive --force /");
    expect(longFlag.level).toBe("block");

    const endOfOpts = await analyzeShellCommandAst("rm -rf -- /");
    expect(endOfOpts.level).toBe("block");
  });

  it("recursively scrubs secrets in nested objects while preserving data:base64 URLs", () => {
    const githubToken = `ghp_${"A1b2C3d4".repeat(4)}`;
    const payload = {
      nested: { headers: { Authorization: `token ${githubToken}` } },
      image: "data:image/png;base64,sk-ant-FakeNotASecretDataUrlPayload000000000000000",
    };
    const res = scrubSecretsFromValue(payload);
    const out = res.value as typeof payload;
    expect(res.redactedCount).toBe(1);
    expect(out.nested.headers.Authorization).not.toContain(githubToken);
    expect(out.image).toBe(payload.image);
  });

  it("scales compaction budgets exponentially on failure and enforces minProgressRatio", async () => {
    const skipped = await runScaledCompaction(async () => "ok", {
      totalItems: 10,
      keepFirstCount: 9,
      minProgressRatio: 0.2,
    });
    expect(skipped.ok).toBe(false);
    expect(skipped.attempts).toBe(0);

    const seenBudgets: number[] = [];
    const res = await runScaledCompaction(
      async (budget) => {
        seenBudgets.push(budget);
        if (seenBudgets.length < 3) throw new Error("context overflow");
        return "summary-ok";
      },
      { initialMaxChars: 1000, scalingFactor: 0.8, maxRetries: 4 },
    );
    expect(res.ok).toBe(true);
    expect(res.value).toBe("summary-ok");
    expect(seenBudgets).toEqual([1000, 800, 640]);
  });

  it("aggregates session metrics across main, subagent, and compaction with cache hit ratio", () => {
    recordSessionUsageSample({
      sessionId: "s-metrics",
      category: "main",
      modelId: "deepseek-chat",
      promptTokens: 200,
      cacheReadTokens: 800,
      completionTokens: 150,
      costUsd: 0.002,
      latencyMs: 500,
    });
    recordSessionUsageSample({
      sessionId: "s-metrics",
      category: "compaction",
      promptTokens: 100,
      cacheReadTokens: 0,
      completionTokens: 50,
      costUsd: 0.0005,
      latencyMs: 300,
    });
    const snap = getSessionMetricsSnapshot("s-metrics");
    expect(snap).toBeDefined();
    expect(snap!.totals.turnCount).toBe(2);
    expect(snap!.totals.promptTokens).toBe(300);
    expect(snap!.totals.cacheReadTokens).toBe(800);
    expect(snap!.totals.completionTokens).toBe(200);
    expect(snap!.cacheHitRatio).toBeCloseTo(800 / 1100, 3);
  });
});
