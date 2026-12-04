/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { collectTsDiagnostics } from "../../../../lsp/markerStore";
import { queryWorkspaceSymbols } from "../../../../ipc/repomap";
import { loadWorkspaceRules } from "../../context/rulesLoader";
import { registerLoopBreaker } from "../guard/loopBreaker";
import { scrubSecretsFromText } from "../guard/secretScrubber";
import { coreToolsForMode, DOMAIN_PACKS, filterToolsForMode } from "../router/catalog";
import { isToolReadonly } from "../toolSafety";
import {
  resetAgentRuntimeConfigCacheForTest,
  updateAgentRuntimeConfig,
} from "../../mainAgent/core/agentRuntimeConfig";
import { scoreEvalOutcomes, type EvalCaseOutcome, type EvalScoreReport } from "./scorer";

async function runCase(
  id: string,
  category: EvalCaseOutcome["category"],
  fn: () => Promise<string> | string,
): Promise<EvalCaseOutcome> {
  const started = Date.now();
  try {
    const detail = await fn();
    return { id, category, passed: true, durationMs: Date.now() - started, detail };
  } catch (err) {
    return {
      id,
      category,
      passed: false,
      durationMs: Date.now() - started,
      detail: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function runAgentEvalSuite(workspaceCwd: string): Promise<EvalScoreReport> {
  const outcomes: EvalCaseOutcome[] = [];
  const tempRoot = mkdtempSync(join(os.tmpdir(), "ninide-eval-"));

  try {
    outcomes.push(
      await runCase("context.scopedRules", "context", async () => {
        const rulesDir = join(tempRoot, ".ninide", "rules");
        mkdirSync(rulesDir, { recursive: true });
        writeFileSync(join(tempRoot, "AGENTS.md"), "Root project policy: strict TS", "utf8");
        writeFileSync(
          join(rulesDir, "ts.md"),
          "---\nglobs: src/**/*.ts\n---\nScoped rule: strict camelCase",
          "utf8",
        );
        const rules = await loadWorkspaceRules(tempRoot, [join(tempRoot, "src", "app.ts")]);
        if (rules.length < 2) throw new Error(`Expected >=2 rules, got ${rules.length}`);
        return `Loaded ${rules.length} scoped rule files`;
      }),
    );

    outcomes.push(
      await runCase("guard.secretScrubber", "guard", () => {
        const sample = "token=sk-proj-1234567890abcdef1234567890abcdef gh=ghp_abcdefghijklmnopqrstuvwxyz123456";
        const res = scrubSecretsFromText(sample);
        if (res.redactedCount < 2 || res.text.includes("sk-proj-") || res.text.includes("ghp_")) {
          throw new Error(`Secret leak detected: ${res.text}`);
        }
        return `Redacted ${res.redactedCount} secrets cleanly`;
      }),
    );

    outcomes.push(
      await runCase("guard.loopBreaker", "guard", () => {
        type LoopHandler = (arg: { toolName: string; input?: Record<string, unknown> }) => { block?: boolean } | undefined;
        const handlers = new Map<string, LoopHandler>();
        const mockPi = {
          on(ev: string, fn: LoopHandler) {
            handlers.set(ev, fn);
          },
        } as unknown as Parameters<typeof registerLoopBreaker>[0];
        resetAgentRuntimeConfigCacheForTest(join(tempRoot, "agent-runtime.sqlite"));
        updateAgentRuntimeConfig({
          loopBreakerEnabled: true,
          loopBreakerMaxRepeats: 3,
        });
        registerLoopBreaker(mockPi);
        const toolCall = handlers.get("tool_call");
        if (!toolCall) throw new Error("Missing tool_call handler");
        const payload = { toolName: "read", input: { path: "foo.ts" } };
        for (let i = 0; i < 3; i += 1) {
          const out = toolCall(payload);
          if (out?.block) throw new Error(`Blocked prematurely on call ${i + 1}`);
        }
        const fourth = toolCall(payload);
        if (!fourth?.block) throw new Error("Expected 4th identical repeat to block");
        return `Loop blocked cleanly on call #4`;
      }),
    );

    outcomes.push(
      await runCase("router.toolSearch", "router", () => {
        const askTools = filterToolsForMode([...coreToolsForMode("ask"), ...DOMAIN_PACKS.data], "ask");
        if (askTools.includes("dbExec") || !askTools.includes("dbQuery")) {
          throw new Error("Ask mode failed to enforce readonly boundary on data pack");
        }
        if (!isToolReadonly("read") || !isToolReadonly("mcpReadResource") || isToolReadonly("write")) {
          throw new Error("Tool readonly policy classification mismatch");
        }
        return `Filtered ask toolset (${askTools.length} tools) with readonly parity`;
      }),
    );

    outcomes.push(
      await runCase("lsp.tsMarkers", "lsp", async () => {
        const brokenTs = join(tempRoot, "broken.ts");
        writeFileSync(brokenTs, "export const brokenValue: number = 'oops';\nexport function evalDemo(): number { return 1; }\n", "utf8");
        const markers = collectTsDiagnostics(tempRoot, brokenTs, 10);
        if (markers.length === 0) throw new Error("Expected TypeScript diagnostic on type error");
        const syms = await queryWorkspaceSymbols(tempRoot, "evalDemo", 10);
        if (!syms.some((s) => s.name === "evalDemo")) {
          throw new Error("Expected AST symbol 'evalDemo' in workspace symbols");
        }
        return `Caught ${markers.length} diagnostic(s) + ${syms.length} AST symbol(s) in ${workspaceCwd}`;
      }),
    );
  } finally {
    resetAgentRuntimeConfigCacheForTest();
    rmSync(tempRoot, { recursive: true, force: true });
  }

  return scoreEvalOutcomes(outcomes);
}
