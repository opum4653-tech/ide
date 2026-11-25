 

















import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = resolve(import.meta.dirname ?? new URL(".", import.meta.url).pathname, "..");
const LIMIT_DEFAULT = Number(process.env.GIANT_FILE_LIMIT ?? 3000);
const results = [];  

function pass(name, detail = "") { results.push({ name, ok: true, detail }); }
function fail(name, detail) { results.push({ name, ok: false, detail }); }

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === "__tests__") continue;
      walk(p, out);
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(p);
    }
  }
  return out;
}

 
const scanRoots = ["src", "electron/main", "packages/runtime", "packages/core"];
const limit = LIMIT_DEFAULT;
const legacy = new Set([
   
  "electron/main/deepseek/deepseek-runtime.ts",
  "src/ninide/platform/renderer-host/src/deepseek-compat.ts",
  "electron/main/casdoor/casdoor-management.ts",
  "electron/main/deepseek/deepseek-generic.ts",
]);
const giants = [];
for (const root of scanRoots) {
  for (const file of walk(resolve(ROOT, root))) {
    const rel = relative(ROOT, file);
    if (legacy.has(rel)) continue;
    const lines = readFileSync(file, "utf8").split("\n").length;
    if (lines > limit) giants.push({ rel, lines });
  }
}
if (giants.length === 0) {
  pass("giant-file-limit", `no core file > ${limit} lines`);
} else {
  const detail = giants.map((g) => `${g.rel} (${g.lines})`).join("; ");
  fail("giant-file-limit", `core files exceed ${limit} lines: ${detail}`);
}

 
try {
  const ptPath = resolve(ROOT, "packages/runtime/ninide-plugin-host/src/pi-passthrough.ts");
  const pt = readFileSync(ptPath, "utf8");
  const ownership = resolve(ROOT, "packages/runtime/ninide-plugin-host/src/capability-ownership.ts");
  const oc = readFileSync(ownership, "utf8");
  const declaresOwnMap = /(const|let)\s+CAPABILITY_TO_PLUGIN_ID\s*=/.test(pt);
  const derives = /from\s+["']\.\/capability-ownership["']/.test(pt) || /AUTHORITY_CAPABILITY_TO_PLUGIN_ID/.test(pt);
  if (!declaresOwnMap && derives) {
    pass("capability-ownership-single-source", "pi-passthrough derives CAPABILITY_TO_PLUGIN_ID from capability-ownership (no self-held duplicate map)");
  } else {
    fail("capability-ownership-single-source", `pi-passthrough duplicate map: declareOwn=${declaresOwnMap}, derivesFromAuthority=${derives}`);
  }
} catch (e) {
  fail("capability-ownership-single-source", `read error: ${e.message}`);
}

 
const args = process.argv.slice(2);
const runVitest = args.includes("--run-vitest");
const runTsc = args.includes("--run-tsc") || args.includes("--run-vitest");

function sh(cmd, label) {
  try {
    execFileSync(cmd.shift(), cmd, { cwd: ROOT, stdio: "pipe", timeout: 600_000 });
    pass(label);
  } catch (e) {
    const out = (e.stdout?.toString() || "").split("\n").slice(-8).join("\n");
    fail(label, (e.message || "") + (out ? ` :: ${out}` : ""));
  }
}

if (runTsc) sh(["npx", "tsc", "--noEmit"], "tsc-noEmit");
if (runVitest) sh(["npx", "vitest", "run", "--reporter=dot"], "vitest-run");

 
const failed = results.filter((r) => !r.ok);
console.log("\n[verify-plan] Architecture acceptance gates:\n");
for (const r of results) {
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${r.name}`);
  if (r.detail && !r.ok) console.log(`       └─ ${r.detail}`);
}
console.log(`\n  → ${results.length - failed.length}/${results.length} gates passed`);
if (failed.length > 0) {
  console.log("[verify-plan] ❌ FAILED\n");
  process.exit(1);
}
console.log("[verify-plan] ✅ ALL PASS\n");
