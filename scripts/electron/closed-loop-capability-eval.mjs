#!/usr/bin/env node
 













import { spawn } from "node:child_process";
import { mkdir, writeFile, readdir, stat } from "node:fs/promises";
import { existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const __filename = fileURLToPath(import.meta.url);
const ROOT = join(dirname(__filename), "..", "..");
 
 
 
 
 
function discoverTestFiles() {
  const out = new Set();
  const collect = (dir) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) collect(full);
      else if (entry.name.endsWith(".test.ts") && !entry.name.endsWith(".d.ts")) out.add(full);
    }
  };
  collect(join(ROOT, "src/lib/__tests__"));
  collect(join(ROOT, "src/stores/__tests__"));
  collect(join(ROOT, "src/components/__tests__"));
  collect(join(ROOT, "electron/main"));
  collect(join(ROOT, "electron/preload"));
  collect(join(ROOT, "apps"));
  collect(join(ROOT, "services"));
  collect(join(ROOT, "evals"));
  collect(join(ROOT, "packages"));
  return [...out].sort();
}
const TEST_FILES = discoverTestFiles();
const REAL_AGENT_OPTIONAL = !!(
  process.env.NINIDE_HARNESS_URL &&
  process.env.NINIDE_HARNESS_TOKEN &&
  process.env.NINIDE_E2E_API_KEY &&
  process.env.NINIDE_E2E_BASE_URL &&
  process.env.NINIDE_E2E_MODEL_ID
);
function spawnVitest(files) {
  return new Promise((resolve) => {
    const args = ["vitest", "run", "--reporter=basic"];
    for (const f of files) args.push(f);
    const child = spawn("npx", args, { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => (out += chunk.toString()));
    child.stderr.on("data", (chunk) => (err += chunk.toString()));
    child.on("exit", (code) => resolve({ code: code ?? 1, out, err }));
  });
}
async function run() {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = join(ROOT, "evidence", "closed-loop", stamp);
  await mkdir(outDir, { recursive: true });
  const summary = {
    schema: "ninide.closed-loop-capability-eval.v1",
    startedAt: new Date().toISOString(),
    finishedAt: null,
    root: ROOT,
    testFiles: TEST_FILES,
    realAgentEvaluated: REAL_AGENT_OPTIONAL,
    vitest: { files: 0, filesPassed: 0, tests: 0, testsPassed: 0, failed: 0, exitCode: null },
    capabilities: [],
    pass: false,
  };
   
   
   
   
  const existing = TEST_FILES.filter((f) => existsSync(f));
  summary.capabilities = existing.map((f) => ({ path: f, exists: true }));
  const result = await spawnVitest(existing);
  await writeFile(join(outDir, "vitest-stdout.txt"), result.out);
  await writeFile(join(outDir, "vitest-stderr.txt"), result.err);
   
  const fileMatch = result.out.match(/Test Files[^\n]*?(\d+)\s+passed/);
  const testMatch = result.out.match(/Tests[^\n]*?(\d+)\s+passed/);
  summary.vitest.exitCode = result.code;
  summary.vitest.files = existing.length;
  summary.vitest.filesPassed = parseInt(fileMatch?.[1] ?? "0", 10);
  summary.vitest.testsPassed = parseInt(testMatch?.[1] ?? "0", 10);
   
   
  const totalMatch = result.out.match(/Tests[^\n]*?\(\s*(\d+)\s*\)/);
  summary.vitest.tests = totalMatch ? parseInt(totalMatch[1], 10) : summary.vitest.testsPassed;
  const failMatch = result.out.match(/Tests[^\n]*?(\d+)\s+failed/);
  summary.vitest.failed = failMatch ? parseInt(failMatch[1], 10) : 0;
   
  if (REAL_AGENT_OPTIONAL) {
    try {
      const { runRealAgentEval } = await import("./closed-loop-real-agent.mjs").catch(() => ({}));
      if (typeof runRealAgentEval === "function") {
        const realResult = await runRealAgentEval({ outDir });
        summary.realAgent = realResult;
      }
    } catch (error) {
      summary.realAgent = { error: String(error) };
    }
  } else {
    summary.realAgent = {
      skipped: true,
      reason:
        "NINIDE_HARNESS_URL / NINIDE_HARNESS_TOKEN / NINIDE_E2E_API_KEY / NINIDE_E2E_BASE_URL / NINIDE_E2E_MODEL_ID not all set",
    };
  }
  summary.finishedAt = new Date().toISOString();
  summary.pass = summary.vitest.exitCode === 0;
  await writeFile(join(outDir, "closed-loop-summary.json"), JSON.stringify(summary, null, 2));
   
  console.log("\n=== NinIDE closed-loop capability eval ===");
  console.log(`Evidence: ${outDir}`);
  console.log(`Test files: ${summary.vitest.files} (passed: ${summary.vitest.filesPassed})`);
  console.log(`Individual tests: ${summary.vitest.tests} (passed: ${summary.vitest.testsPassed}, failed: ${summary.vitest.failed})`);
  console.log(`Real agent run: ${REAL_AGENT_OPTIONAL ? "yes" : "skipped (no creds)"}`);
  console.log(`Overall pass: ${summary.pass ? "✅" : "❌"}`);
  process.exit(summary.pass ? 0 : 1);
}
run().catch((error) => {
  console.error("closed-loop eval failed:", error);
  process.exit(2);
});
