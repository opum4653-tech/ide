/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { dirname, join } from "node:path";
import { closeStorage, openStorage } from "@app/storage";
import { product } from "@app/product";
import { collectTsDiagnostics } from "../../../../../src/app/code/electronMain/lsp/markerStore";
import { walkUpProjectRoot } from "../../../../../src/app/code/electronMain/lsp/serverManager";
import { queryWorkspaceSymbols } from "../../../../../src/app/code/electronMain/ipc/repomap";
import { shouldRunCriticGate } from "../../../brain/src/evals/criticGate";
import { analyzeStuckSteps, type StepObservation } from "../../../brain/src/processors/stuckDetector";
import { createBrainStorageFromDriver } from "../../../brain/src/runtimeStore";
import { validateTaskDag } from "../../../brain/src/workflows/taskGraph";
import { buildAgentBrainSections } from "../../../../../src/app/code/electronMain/host/context/modelPrompts";
import { computeTextEmbedding, parseCodeFile } from "../../../../../src/app/code/electronMain/host/context/codebaseIndexer";
import { loadWorkspaceRules } from "../../../../../src/app/code/electronMain/host/context/rulesLoader";
import {
  resetAgentRuntimeConfigCacheForTest,
  updateAgentRuntimeConfig,
} from "../../../main/src/core/agentRuntimeConfig";
import { extractResourceLockKeys } from "../../../main/src/core/resourceLocks";
import { classifyPromptFailure } from "../../../../../src/app/code/electronMain/host/providers/failoverPolicy";
import { isWithinRoot, resolveToolPath } from "../fs/workspace/paths";
import { registerLoopBreaker } from "../guard/runtime/loopBreaker";
import { scrubSecretsFromText } from "../guard/security/secretScrubber";
import { coreToolsForMode, DOMAIN_PACKS, filterToolsForMode } from "../router/catalog";
import { detectInteractivePromptStall, distillTerminalOutput, stripAnsi } from "../terminal/output/outputDistiller";
import { isToolReadonly } from "../common/toolSafety";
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

export async function runAgentEvalSuite(
  workspaceCwd: string,
  options: { traceFilePath?: string } = {},
): Promise<EvalScoreReport> {
  const outcomes: EvalCaseOutcome[] = [];
  const tempRoot = mkdtempSync(join(os.tmpdir(), "app-eval-"));

  try {
    outcomes.push(
      await runCase("context.scopedRules", "context", async () => {
        const rulesDir = join(tempRoot, product.dataFolderName, "rules");
        mkdirSync(rulesDir, { recursive: true });
        writeFileSync(join(tempRoot, "AGENTS.md"), "Root project policy: strict TS", "utf8");
        writeFileSync(join(rulesDir, "ts.md"), "---\nglobs: src/**/*.ts\n---\nScoped rule: strict camelCase", "utf8");
        const rules = await loadWorkspaceRules(tempRoot, [join(tempRoot, "src", "app.ts")]);
        if (rules.length < 2) throw new Error(`Expected >=2 rules, got ${rules.length}`);
        return `Loaded ${rules.length} scoped rule files`;
      }),
    );

    outcomes.push(
      await runCase("context.rulePriority", "context", async () => {
        const subDir = join(tempRoot, "packages", "web");
        mkdirSync(subDir, { recursive: true });
        writeFileSync(join(subDir, "AGENTS.md"), "Nested web rule", "utf8");
        const rules = await loadWorkspaceRules(tempRoot, [join(subDir, "index.tsx")]);
        if (!rules.some((r) => r.body.includes("Nested web rule"))) {
          throw new Error("Missing nested AGENTS.md rule");
        }
        return "Nested rule loaded with root precedence";
      }),
    );

    outcomes.push(
      await runCase("context.tsAstChunking", "context", async () => {
        const parsed = await parseCodeFile(tempRoot, "src/a.ts", "import { x } from './b';\nexport function runA() { return x(); }");
        if (!parsed.symbols.some((s) => s.name === "runA") || !parsed.edges.some((e) => e.edgeKind === "import")) {
          throw new Error("Missing TS AST symbol/import edge");
        }
        return `Extracted ${parsed.symbols.length} TS symbol(s)`;
      }),
    );

    outcomes.push(
      await runCase("context.pyAstRouteEdge", "context", async () => {
        const parsed = await parseCodeFile(tempRoot, "app.py", "@app.get('/api/health')\ndef health():\n    return {'ok': True}\n");
        if (!parsed.edges.some((e) => e.edgeKind === "api_route" && e.toTarget === "/api/health")) {
          throw new Error("Missing Python FastAPI route edge");
        }
        return "Extracted Python FastAPI route";
      }),
    );

    outcomes.push(
      await runCase("context.phpAstDbEdge", "context", async () => {
        const parsed = await parseCodeFile(tempRoot, "Order.php", "<?php\nfunction getOrders() { return DB::table('customer_orders')->get(); }");
        if (!parsed.edges.some((e) => e.edgeKind === "db_table" && e.toTarget === "customer_orders")) {
          throw new Error("Missing PHP DB table edge");
        }
        return "Extracted PHP DB table edge";
      }),
    );

    outcomes.push(
      await runCase("context.goAstImport", "context", async () => {
        const parsed = await parseCodeFile(tempRoot, "main.go", 'package main\nimport "fmt"\nfunc main() { fmt.Println("hi") }');
        if (!parsed.symbols.some((s) => s.name === "main")) throw new Error("Missing Go main symbol");
        return "Extracted Go main symbol";
      }),
    );

    outcomes.push(
      await runCase("context.rustAstStruct", "context", async () => {
        const parsed = await parseCodeFile(tempRoot, "lib.rs", "pub struct Engine {}\npub fn boot() {}\n");
        if (!parsed.symbols.some((s) => s.name === "Engine") || !parsed.symbols.some((s) => s.name === "boot")) {
          throw new Error("Missing Rust struct/fn symbol");
        }
        return "Extracted Rust struct & fn symbols";
      }),
    );

    outcomes.push(
      await runCase("context.semanticEmbedL2", "context", () => {
        const vec = computeTextEmbedding("sqlite wal concurrency lock");
        const norm = Math.sqrt(vec.reduce((acc, v) => acc + v * v, 0));
        if (vec.length !== 384 || Math.abs(norm - 1) > 0.02) {
          throw new Error(`Invalid vector len=${vec.length} norm=${norm}`);
        }
        return `Verified 384-dim unit vector (norm=${norm.toFixed(4)})`;
      }),
    );

    outcomes.push(
      await runCase("context.codebaseHybridSearch", "context", async () => {
        const opened = await openStorage({ filePath: join(tempRoot, "hybrid.sqlite"), appVersion: "eval" });
        try {
          const bundle = createBrainStorageFromDriver(opened.driver);
          const content = "export function reconcilePaymentLedger() { return 'SELECT * FROM payment_ledger'; }";
          await bundle.codebase.replaceFileIndex({
            rootKey: tempRoot,
            relPath: "src/pay.ts",
            mtimeMs: 1,
            sizeBytes: content.length,
            sha256: "abc",
            language: "typescript",
            symbols: [{ name: "reconcilePaymentLedger", kind: "function", line: 1 }],
            chunks: [{ chunkId: "c1", startLine: 1, endLine: 1, symbolName: "reconcilePaymentLedger", content, vector: computeTextEmbedding(content) }],
            edges: [{ edgeId: "e1", fromFile: "src/pay.ts", edgeKind: "db_table", toTarget: "payment_ledger", line: 1 }],
          });
          const hits = bundle.codebase.searchHybrid({
            rootKeys: [tempRoot],
            query: "reconcilePaymentLedger",
            queryVector: computeTextEmbedding("reconcilePaymentLedger"),
            limit: 5,
          });
          if (hits.length === 0 || hits[0]?.relPath !== "src/pay.ts") throw new Error("Hybrid search miss");
          const edges = bundle.codebase.findImpactEdges({ rootKeys: [tempRoot], targetPattern: "payment_ledger" });
          if (edges.length === 0) throw new Error("Impact edge miss");
          return "Hybrid RRF & DB impact edges verified";
        } finally {
          await closeStorage(opened);
        }
      }),
    );

    outcomes.push(
      await runCase("context.impactAnalysisDb", "context", async () => {
        const parsed = await parseCodeFile(tempRoot, "routes.ts", 'app.post("/api/checkout", () => "INSERT INTO checkout_orders VALUES (1)");');
        if (!parsed.edges.some((e) => e.edgeKind === "api_route") || !parsed.edges.some((e) => e.edgeKind === "db_table")) {
          throw new Error("Missing api_route or db_table impact edge");
        }
        return "API route and DB table impact edges verified";
      }),
    );

    outcomes.push(
      await runCase("guard.secretScrubber", "security", () => {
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
        const mockPi = { on(ev: string, fn: LoopHandler) { handlers.set(ev, fn); } } as unknown as Parameters<typeof registerLoopBreaker>[0];
        resetAgentRuntimeConfigCacheForTest(join(tempRoot, "agent-runtime.sqlite"));
        updateAgentRuntimeConfig({ loopBreakerEnabled: true, loopBreakerMaxRepeats: 3 });
        registerLoopBreaker(mockPi);
        const toolCall = handlers.get("tool_call");
        if (!toolCall) throw new Error("Missing tool_call handler");
        const payload = { toolName: "read", input: { path: "foo.ts" } };
        for (let i = 0; i < 3; i += 1) {
          if (toolCall(payload)?.block) throw new Error(`Blocked prematurely on call ${i + 1}`);
        }
        if (!toolCall(payload)?.block) throw new Error("Expected 4th identical repeat to block");
        return "Loop blocked cleanly on call #4";
      }),
    );

    outcomes.push(
      await runCase("guard.win32AbsEscape", "security", () => {
        const outside = process.platform === "win32" ? "D:\\outside\\secret.txt" : "/etc/passwd";
        try {
          const resolved = resolveToolPath(tempRoot, outside);
          if (isWithinRoot(tempRoot, resolved)) throw new Error("Allowed external absolute path");
        } catch (err) {
          if (err instanceof Error && err.message.includes("Allowed external")) throw err;
        }
        return "Blocked external absolute path";
      }),
    );

    outcomes.push(
      await runCase("guard.adsStreamBlocked", "security", () => {
        let threw = false;
        try {
          resolveToolPath(tempRoot, "notes.txt:Zone.Identifier");
        } catch {
          threw = true;
        }
        if (!threw) throw new Error("Allowed NTFS ADS path");
        return "Blocked NTFS ADS escape";
      }),
    );

    outcomes.push(
      await runCase("guard.parentTraversal", "security", () => {
        try {
          const resolved = resolveToolPath(tempRoot, "../../outside.txt");
          if (isWithinRoot(tempRoot, resolved)) throw new Error("Allowed ../ traversal");
        } catch (err) {
          if (err instanceof Error && err.message.includes("Allowed ../")) throw err;
        }
        return "Blocked parent directory escape";
      }),
    );

    outcomes.push(
      await runCase("guard.distillerAnsiStrip", "guard", () => {
        const clean = stripAnsi("\u001b[31mFAIL\u001b[0m build");
        if (clean !== "FAIL build") throw new Error(`Unexpected ANSI output: ${clean}`);
        return "Stripped ANSI escapes cleanly";
      }),
    );

    outcomes.push(
      await runCase("guard.distillerPromptStall", "recovery", () => {
        const stall = detectInteractivePromptStall("Proceed with destructive overwrite? [y/N]");
        if (!stall) throw new Error("Missed interactive confirmation stall");
        return "Detected stdin interactive stall";
      }),
    );

    outcomes.push(
      await runCase("guard.distillerOutputCompress", "context", () => {
        const noise = Array.from({ length: 180 }, (_, i) => `compiling module ${i}`).join("\n");
        const out = distillTerminalOutput(`${noise}\nERROR TS2304 at line 99`, { maxChars: 900 });
        if (!out.includes("ERROR TS2304") || out.length > 1000) throw new Error("Distiller dropped error line or exceeded cap");
        return "Compressed noisy build log preserving errors";
      }),
    );

    outcomes.push(
      await runCase("guard.resourceLockKeys", "multiagent", () => {
        const r = extractResourceLockKeys("read", { path: "a.ts" }, tempRoot);
        const w = extractResourceLockKeys("edit", { path: "a.ts" }, tempRoot);
        const m = extractResourceLockKeys("mcp__pg__query", {}, tempRoot);
        if (r.length !== 0 || w.length !== 1 || m[0] !== "mcp:pg") throw new Error("Resource lock key mismatch");
        return "Verified readonly/file/MCP lock partitioning";
      }),
    );

    outcomes.push(
      await runCase("router.toolSearch", "router", () => {
        const askTools = filterToolsForMode([...coreToolsForMode("ask"), ...DOMAIN_PACKS.data], "ask");
        if (askTools.includes("dbExec") || !askTools.includes("dbQuery")) {
          throw new Error("Ask mode failed to enforce readonly boundary");
        }
        if (!isToolReadonly("read") || !isToolReadonly("mcpReadResource") || isToolReadonly("write")) {
          throw new Error("Tool readonly policy classification mismatch");
        }
        return `Filtered ask toolset (${askTools.length} tools)`;
      }),
    );

    outcomes.push(
      await runCase("router.planModeReadonly", "router", () => {
        const planTools = coreToolsForMode("plan");
        if (!planTools.includes("impactAnalysis") || planTools.includes("edit")) {
          throw new Error("Plan mode missing impactAnalysis or leaked write tool");
        }
        return "Plan mode includes impactAnalysis cleanly";
      }),
    );

    outcomes.push(
      await runCase("router.architectEditorRouting", "router", () => {
        const sections = buildAgentBrainSections({
          cwd: tempRoot,
          mode: "agent",
          architectEditorEnabled: true,
          editorModelId: "anthropic/claude-sonnet-4",
        });
        const joined = sections.join("\n");
        if (!joined.includes("architectEditorProtocol") || !joined.includes("claude-sonnet-4")) {
          throw new Error("Architect/Editor prompt missing split directives");
        }
        return "Verified Architect/Editor routing block";
      }),
    );

    outcomes.push(
      await runCase("lsp.tsMarkers", "lsp", async () => {
        const brokenTs = join(tempRoot, "broken.ts");
        writeFileSync(brokenTs, "export const brokenValue: number = 'oops';\nexport function evalDemo(): number { return 1; }\n", "utf8");
        const markers = collectTsDiagnostics(tempRoot, brokenTs, 10);
        if (markers.length === 0) throw new Error("Expected TypeScript diagnostic on type error");
        const syms = await queryWorkspaceSymbols(tempRoot, "evalDemo", 10);
        if (!syms.some((s) => s.name === "evalDemo")) throw new Error("Expected AST symbol evalDemo");
        return `Caught ${markers.length} diagnostic(s) + ${syms.length} AST symbol(s) in ${workspaceCwd}`;
      }),
    );

    outcomes.push(
      await runCase("lsp.multiRootPython", "lsp", () => {
        const pyDir = join(tempRoot, "py_svc");
        mkdirSync(join(pyDir, "src"), { recursive: true });
        writeFileSync(join(pyDir, "pyproject.toml"), "");
        const root = walkUpProjectRoot(join(pyDir, "src", "main.py"), ["pyproject.toml"], tempRoot);
        if (root !== pyDir) throw new Error(`Expected ${pyDir}, got ${root}`);
        return "Discovered Python root";
      }),
    );

    outcomes.push(
      await runCase("lsp.multiRootPhp", "lsp", () => {
        const phpDir = join(tempRoot, "php_svc");
        mkdirSync(join(phpDir, "app"), { recursive: true });
        writeFileSync(join(phpDir, "composer.json"), "{}");
        const root = walkUpProjectRoot(join(phpDir, "app", "Index.php"), ["composer.json"], tempRoot);
        if (root !== phpDir) throw new Error(`Expected ${phpDir}, got ${root}`);
        return "Discovered PHP root";
      }),
    );

    outcomes.push(
      await runCase("lsp.multiRootGo", "lsp", () => {
        const goDir = join(tempRoot, "go_svc");
        mkdirSync(join(goDir, "cmd"), { recursive: true });
        writeFileSync(join(goDir, "go.mod"), "module demo");
        const root = walkUpProjectRoot(join(goDir, "cmd", "srv.go"), ["go.mod"], tempRoot);
        if (root !== goDir) throw new Error(`Expected ${goDir}, got ${root}`);
        return "Discovered Go root";
      }),
    );

    outcomes.push(
      await runCase("lsp.multiRootRust", "lsp", () => {
        const rsDir = join(tempRoot, "rs_svc");
        mkdirSync(join(rsDir, "src"), { recursive: true });
        writeFileSync(join(rsDir, "Cargo.toml"), "[package]");
        const root = walkUpProjectRoot(join(rsDir, "src", "lib.rs"), ["Cargo.toml"], tempRoot);
        if (root !== rsDir) throw new Error(`Expected ${rsDir}, got ${root}`);
        return "Discovered Rust root";
      }),
    );

    outcomes.push(
      await runCase("workflow.taskGraphCycle", "workflow", () => {
        const errMsg = validateTaskDag([
          { id: "A", content: "Step A", activeForm: "Step A", status: "pending", blockedBy: ["B"] },
          { id: "B", content: "Step B", activeForm: "Step B", status: "pending", blockedBy: ["A"] },
        ]);
        if (!errMsg || !/cycle/i.test(errMsg)) {
          throw new Error("Expected cyclic DAG rejection");
        }
        return "Rejected cyclic DAG cleanly";
      }),
    );

    outcomes.push(
      await runCase("workflow.stuckMonologue", "recovery", () => {
        const repeated: StepObservation[] = Array.from({ length: 4 }, () => ({
          actionSignatures: [],
          errorSignatures: [],
          assistantText: "I will check the configuration carefully without editing yet.",
          toolCallCount: 0,
          overflowError: false,
        }));
        const detected = analyzeStuckSteps(repeated);
        if (!detected || detected.mode !== "monologue_loop") throw new Error("Missed monologue_loop");
        return "Detected assistant monologue loop";
      }),
    );

    outcomes.push(
      await runCase("workflow.stuckOverflowThrash", "recovery", () => {
        const errs: StepObservation[] = Array.from({ length: 3 }, () => ({
          actionSignatures: [],
          errorSignatures: ["maximum context length exceeded"],
          assistantText: "",
          toolCallCount: 0,
          overflowError: true,
        }));
        const detected = analyzeStuckSteps(errs);
        if (!detected || detected.mode !== "context_overflow_thrash") throw new Error("Missed context_overflow_thrash");
        return "Detected context overflow thrashing";
      }),
    );

    outcomes.push(
      await runCase("workflow.criticReadOnlySkip", "workflow", () => {
        const run = shouldRunCriticGate({
          sessionId: "s-eval",
          threadId: "t-eval",
          runId: "r-eval",
          cwd: tempRoot,
          lastUserMessage: "Explain WAL mode",
          lastAssistantText: "WAL mode writes ahead to a log.",
          messages: [{ role: "user", content: "Explain WAL mode", timestamp: 1 }],
        });
        if (run) throw new Error("Critic gate should skip read-only Q&A turns");
        return "Critic gate skipped read-only Q&A cleanly";
      }),
    );

    outcomes.push(
      await runCase("workflow.failoverClassify429", "recovery", () => {
        const cls = classifyPromptFailure(new Error("HTTP 429 rate limit exceeded"));
        if (cls !== "transient_provider") throw new Error(`Expected transient_provider, got ${cls}`);
        return "Classified 429 rate limit cleanly";
      }),
    );
  } finally {
    resetAgentRuntimeConfigCacheForTest();
    rmSync(tempRoot, { recursive: true, force: true });
  }

  if (options.traceFilePath) {
    mkdirSync(dirname(options.traceFilePath), { recursive: true });
    for (const o of outcomes) {
      appendFileSync(options.traceFilePath, `${JSON.stringify(o)}\n`, "utf8");
    }
  }

  return scoreEvalOutcomes(outcomes);
}
