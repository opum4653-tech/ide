/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { closeStorage, openStorage } from "@app/storage";
import { afterEach, describe, expect, it } from "vitest";
import { setBrainStorageForTests, createBrainStorageFromDriver } from "../../brain/runtimeStore";
import { CodebaseIndexer } from "../../context/codebaseIndexer";
import { classifySearchIntent } from "../intentClassifier";
import { getUnifiedSearchEngine, resetUnifiedSearchEngineForTests } from "../searchEngine";
import { registerFastSearchTools } from "../searchTools";

const tempDirs: string[] = [];

function makeTempDir(prefix = "app-sbrain-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function seedBehavioralFixtureRepo(root: string): void {
  mkdirSync(join(root, "src", "auth"), { recursive: true });
  mkdirSync(join(root, "src", "models"), { recursive: true });
  mkdirSync(join(root, "src", "billing"), { recursive: true });
  mkdirSync(join(root, "src", "sessions"), { recursive: true });
  mkdirSync(join(root, "src", "routes"), { recursive: true });
  mkdirSync(join(root, "src", "config"), { recursive: true });
  mkdirSync(join(root, "src", "tests"), { recursive: true });

  writeFileSync(
    join(root, "src", "auth", "validator.ts"),
    [
      "export interface AuthValidationResult { valid: boolean; userId?: string; }",
      "export function validateAccessToken(bearer: string): AuthValidationResult {",
      "  if (!bearer.startsWith('Bearer ')) return { valid: false };",
      "  return { valid: true, userId: 'u_1' };",
      "}",
    ].join("\n"),
  );
  writeFileSync(
    join(root, "src", "tests", "auth.test.ts"),
    "// Mention validateAccessToken in test comment and assertion\nconst ok = true;\n",
  );
  writeFileSync(
    join(root, "src", "models", "routingPolicy.ts"),
    [
      "import { providerPresets } from '../config/runtimeSettings';",
      "export function resolveActiveProviderChoice(taskKind: string): string {",
      "  if (taskKind === 'reasoning') return providerPresets.reasoningProvider;",
      "  return providerPresets.defaultModelId;",
      "}",
    ].join("\n"),
  );
  writeFileSync(
    join(root, "src", "billing", "ledgerService.ts"),
    [
      "export class SettlementPolicy { readonly maxPending = 10; }",
      "export function reserveCredits(accountId: string, amount: number): boolean {",
      "  if (amount > 99999) throw new Error('QuantumLedgerOverflowError: amount exceeds cap');",
      "  return accountId.length > 0 && amount > 0;",
      "}",
    ].join("\n"),
  );
  writeFileSync(
    join(root, "src", "routes", "billingApi.ts"),
    [
      "import { reserveCredits, SettlementPolicy } from '../billing/ledgerService';",
      "export function registerBillingRoutes(app: { post: (p: string, fn: () => boolean) => void }) {",
      "  const policy = new SettlementPolicy();",
      "  app.post('/api/billing/settle', () => {",
      "    return reserveCredits('acct-1', policy.maxPending);",
      "  });",
      "}",
    ].join("\n"),
  );
  writeFileSync(
    join(root, "src", "sessions", "crashRecovery.ts"),
    [
      "export async function restoreSuspendedSessionState(sessionId: string): Promise<boolean> {",
      "  return sessionId.length > 0;",
      "}",
    ].join("\n"),
  );
  writeFileSync(
    join(root, "src", "config", "runtimeSettings.ts"),
    [
      "export const providerPresets = {",
      "  defaultModelId: 'deepseek-v4.1-flash',",
      "  reasoningProvider: 'anthropic',",
      "  fallbackTimeoutMs: 15000,",
      "};",
    ].join("\n"),
  );
  writeFileSync(
    join(root, "src", "sessions", "loopGuard.ts"),
    [
      "export function detectStalledBackgroundExecution(steps: number): boolean {",
      "  return steps > 20;",
      "}",
    ].join("\n"),
  );
}

afterEach(() => {
  setBrainStorageForTests(null);
  resetUnifiedSearchEngineForTests();
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Section 12 — Search Brain Behavioral Intelligence Tests", () => {
  it("classifies search intents accurately without calling an external LLM", () => {
    expect(classifySearchIntent("Find `reserveCredits`").intent).toBe("exact_text");
    expect(classifySearchIntent("Where is validateAccessToken defined?").intent).toBe("function_definition");
    expect(classifySearchIntent("Where is reserveCredits called?").intent).toBe("reference_discovery");
    expect(classifySearchIntent("Which files could be affected by changing SettlementPolicy?").intent).toBe("change_impact");
    expect(classifySearchIntent("Find where model providers are configured").intent).toBe("config_discovery");
    expect(classifySearchIntent("Trace /api/billing/settle request across modules").intent).toBe("api_tracing");
  });

  it("solves all 12 Section 12 behavioral scenarios cleanly on an unfamiliar indexed repo", async () => {
    const root = makeTempDir("sbrain-repo-");
    const dbDir = makeTempDir("sbrain-db-");
    seedBehavioralFixtureRepo(root);

    const opened = await openStorage({ filePath: join(dbDir, "brain.sqlite"), appVersion: "test" });
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      setBrainStorageForTests(bundle);

      const indexer = new CodebaseIndexer(() => bundle.codebase);
      await indexer.indexWorkspaceRoot(root, { force: true });

      const engine = getUnifiedSearchEngine();
      await engine.getOrCreateWorkspace(root, makeTempDir("sbrain-idx-")).trigramIndex.buildFullOrIncremental();

      // 1. Find where authentication is validated (implementation must outrank test comments!)
      const r1 = await engine.searchBrain({ cwd: root, query: "Find where authentication is validated" });
      expect(r1.files[0]).toBe("src/auth/validator.ts");
      expect(r1.hits[0]?.freshness).toBe("verified_disk");

      // 2. Identify where model selection occurs without naming the function
      const r2 = await engine.searchBrain({ cwd: root, query: "where the app decides which model to use" });
      expect(r2.files).toContain("src/models/routingPolicy.ts");

      // 3. Find the source of an unknown runtime error
      const r3 = await engine.searchBrain({ cwd: root, query: "QuantumLedgerOverflowError" });
      expect(r3.hits.some((h) => h.file === "src/billing/ledgerService.ts" && h.line === 3)).toBe(true);

      // 4. Trace an API route across modules
      const r4 = await engine.searchBrain({ cwd: root, query: "Trace /api/billing/settle" });
      expect(r4.files).toContain("src/routes/billingApi.ts");

      // 5. Locate callers of reserveCredits
      const r5 = await engine.searchBrain({ cwd: root, query: "callers of reserveCredits" });
      expect(r5.files).toContain("src/routes/billingApi.ts");

      // 6. Change impact investigation
      const r6 = await engine.searchBrain({ cwd: root, query: "Which files could be affected by changing SettlementPolicy?" });
      expect(r6.files).toContain("src/routes/billingApi.ts");
      expect(r6.files).toContain("src/billing/ledgerService.ts");

      // 7. Configuration discovery
      const r7 = await engine.searchBrain({ cwd: root, query: "where fallbackTimeoutMs and model providers are configured" });
      expect(r7.files[0]).toBe("src/config/runtimeSettings.ts");

      // 8. Session recovery logic
      const r8 = await engine.searchBrain({ cwd: root, query: "Locate automatic session recovery logic" });
      expect(r8.files).toContain("src/sessions/crashRecovery.ts");

      // 9. Described behavior without exact symbol terminology
      const r9 = await engine.searchBrain({ cwd: root, query: "detecting stalled background loops" });
      expect(r9.files).toContain("src/sessions/loopGuard.ts");

      // 10 & 11. Detect and correct stale index results when disk changes immediately
      writeFileSync(
        join(root, "src", "sessions", "crashRecovery.ts"),
        "export async function healDroppedSessionFlow(sessionId: string): Promise<boolean> {\n  return sessionId.length > 0;\n}\n",
      );
      engine.notifyFileMutated(root, "src/sessions/crashRecovery.ts", false);

      const staleCheck = await engine.searchBrain({ cwd: root, query: "restoreSuspendedSessionState" });
      expect(staleCheck.hits.some((h) => h.snippet.includes("restoreSuspendedSessionState"))).toBe(false);

      const freshCheck = await engine.searchBrain({ cwd: root, query: "healDroppedSessionFlow" });
      expect(freshCheck.hits.some((h) => h.file === "src/sessions/crashRecovery.ts" && h.freshness === "verified_disk")).toBe(true);

      // 12. Identify insufficient evidence cleanly (no fabricated hits)
      const r12 = await engine.searchBrain({ cwd: root, query: "nonExistentZx99QuantumSymbol" });
      expect(r12.stoppedReason).toBe("no_matches");
      expect(r12.hits).toHaveLength(0);

      // Also verify grep & find guarded tools registered cleanly
      const registered = new Map<string, { execute: (id: string, p: Record<string, unknown>) => Promise<{ details: Record<string, unknown> }> }>();
      const fakePi = {
        registerTool: (def: { name: string; execute: (id: string, p: Record<string, unknown>) => Promise<{ details: Record<string, unknown> }> }) => {
          registered.set(def.name, def);
        },
        on: () => undefined,
      } as unknown as ExtensionAPI;
      registerFastSearchTools(fakePi, root);

      const grepRes = await registered.get("grep")!.execute("g1", { pattern: "reserveCredits", literal: true });
      expect(Number(grepRes.details.matchCount)).toBeGreaterThanOrEqual(2);

      const findRes = await registered.get("find")!.execute("f1", { pattern: "**/*.ts" });
      expect(Number(findRes.details.count)).toBeGreaterThanOrEqual(7);

      // Root confinement check on grep path (registerGuardedTool returns normalized error payload)
      const confined = (await registered.get("grep")!.execute("g2", { pattern: "x", path: "../outside" })) as unknown as {
        details?: { ok?: boolean; error?: string };
        content: Array<{ text: string }>;
      };
      expect(confined.details?.ok).toBe(false);
      expect(confined.content[0]?.text).toMatch(/escapes/i);
    } finally {
      await closeStorage(opened);
    }
  });
});
