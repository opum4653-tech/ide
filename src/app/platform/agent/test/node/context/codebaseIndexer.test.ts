/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeStorage, openStorage, type OpenStorageResult } from "@app/storage";
import { afterEach, describe, expect, it } from "vitest";
import { LspServerRegistry, walkUpProjectRoot } from "../../../../workspace/lsp/node/serverManager";
import { createBrainStorageFromDriver } from "../../../node/brain/runtimeStore";
import { CodebaseIndexer, parseCodeFile } from "../../../node/context/codebaseIndexer";

const tempDirs: string[] = [];

function makeTempDir(prefix = "app-indexer-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function openTempIndexStore(): Promise<{ opened: OpenStorageResult; indexer: CodebaseIndexer }> {
  const dbDir = makeTempDir("app-idx-db-");
  const opened = await openStorage({ filePath: join(dbDir, "index.sqlite"), appVersion: "test" });
  const bundle = createBrainStorageFromDriver(opened.driver);
  const indexer = new CodebaseIndexer(() => bundle.codebase);
  return { opened, indexer };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("P3.3 Multi-Root CodebaseIndexer, web-tree-sitter AST & LspServerRegistry", () => {
  it("parses TS, Python, and PHP AST symbols alongside API route & DB table edges", async () => {
    const tsParsed = await parseCodeFile(
      "/repo",
      "src/usersRoute.ts",
      `import { db } from "./db";
export function registerUsers(app: any) {
  app.get("/api/users", async () => {
    return db.query("SELECT id, email FROM users_accounts");
  });
}`,
    );
    expect(tsParsed.language).toBe("typescript");
    expect(tsParsed.symbols.some((s) => s.name === "registerUsers")).toBe(true);
    expect(tsParsed.edges.some((e) => e.edgeKind === "import" && e.toTarget === "./db")).toBe(true);
    expect(tsParsed.edges.some((e) => e.edgeKind === "api_route" && e.toTarget === "/api/users")).toBe(true);
    expect(tsParsed.edges.some((e) => e.edgeKind === "db_table" && e.toTarget === "users_accounts")).toBe(true);

    const pyParsed = await parseCodeFile(
      "/repo",
      "backend/main.py",
      `from fastapi import FastAPI
app = FastAPI()
@app.get("/api/health")
def read_health():
    return {"ok": True}
`,
    );
    expect(pyParsed.language).toBe("python");
    expect(pyParsed.symbols.some((s) => s.name === "read_health")).toBe(true);
    expect(pyParsed.edges.some((e) => e.edgeKind === "api_route" && e.toTarget === "/api/health")).toBe(true);

    const phpParsed = await parseCodeFile(
      "/repo",
      "routes/web.php",
      `<?php
use Illuminate\\Support\\Facades\\Route;
function loadOrdersReport() {
  return DB::table("customer_orders")->get();
}
Route::post('/api/orders', 'OrderController@store');
`,
    );
    expect(phpParsed.language).toBe("php");
    expect(phpParsed.symbols.some((s) => s.name === "loadOrdersReport")).toBe(true);
    expect(phpParsed.edges.some((e) => e.edgeKind === "db_table" && e.toTarget === "customer_orders")).toBe(true);
    expect(phpParsed.edges.some((e) => e.edgeKind === "api_route" && e.toTarget === "/api/orders")).toBe(true);
  });

  it("indexes multiple workspace roots incrementally, prunes deletions, and answers hybrid + impact queries", async () => {
    const rootA = makeTempDir("root-a-");
    const rootB = makeTempDir("root-b-");
    mkdirSync(join(rootA, "src"), { recursive: true });
    mkdirSync(join(rootB, "api"), { recursive: true });

    writeFileSync(
      join(rootA, "src", "billingService.ts"),
      `export function settleInvoiceBalance(accountId: string) {
  return "UPDATE invoice_ledger SET settled = 1 WHERE account_id = ?";
}
`,
    );
    writeFileSync(
      join(rootA, "src", "obsoleteHelper.ts"),
      `export function temporaryDeadHelper() { return 42; }\n`,
    );
    writeFileSync(
      join(rootB, "api", "billing.py"),
      `def post_billing_webhook():
    # POST "/api/billing/settle"
    app_route = app.post("/api/billing/settle")
    return settleInvoiceBalance("acc-1")
`,
    );

    const { opened, indexer } = await openTempIndexStore();
    try {
      const firstRun = await indexer.indexWorkspaceRoots([rootA, rootB]);
      expect(firstRun[0]?.indexed).toBe(2);
      expect(firstRun[1]?.indexed).toBe(1);
      expect(firstRun[0]?.astParsed).toBeGreaterThan(0);

      // Second incremental pass skips all unchanged files
      const secondRun = await indexer.indexWorkspaceRoots([rootA, rootB]);
      expect(secondRun[0]?.skippedUnchanged).toBe(2);
      expect(secondRun[0]?.indexed).toBe(0);
      expect(secondRun[1]?.skippedUnchanged).toBe(1);

      // Update one file and delete obsoleteHelper.ts
      writeFileSync(
        join(rootA, "src", "billingService.ts"),
        `export function settleInvoiceBalance(accountId: string, currency: string) {
  return "UPDATE invoice_ledger SET settled = 1";
}
`,
      );
      unlinkSync(join(rootA, "src", "obsoleteHelper.ts"));

      const thirdRun = await indexer.indexWorkspaceRoots([rootA, rootB], { force: false });
      expect(thirdRun[0]?.indexed).toBe(1);
      expect(thirdRun[0]?.deleted).toBe(1);

      // Hybrid search finds settleInvoiceBalance and deleted symbol is gone
      const hits = indexer.searchHybrid([rootA, rootB], "settleInvoiceBalance currency", 5);
      expect(hits.some((h) => h.relPath === "src/billingService.ts")).toBe(true);
      const staleHits = indexer.searchHybrid([rootA], "temporaryDeadHelper", 5);
      expect(staleHits).toHaveLength(0);

      // Cross-root impact analysis finds callers and DB tables
      const impact = indexer.analyzeImpact([rootA, rootB], { target: "invoice_ledger" });
      expect(impact.dbTables).toContain("invoice_ledger");
      expect(impact.impactedFiles).toContain("src/billingService.ts");

      const callerImpact = indexer.analyzeImpact([rootA, rootB], { target: "settleInvoiceBalance" });
      expect(callerImpact.impactedFiles).toContain("api/billing.py");

      const repoMap = indexer.buildRankedRepoMap(rootA, 10);
      expect(repoMap?.files.length).toBe(1);
      expect(repoMap?.files[0]?.file).toBe("src/billingService.ts");
    } finally {
      indexer.disposeWatchers();
      await closeStorage(opened);
    }
  });

  it("discovers per-language project roots via walk-up markers in LspServerRegistry", () => {
    const monorepo = makeTempDir("mono-");
    const phpDir = join(monorepo, "services", "laravel");
    const pyDir = join(monorepo, "ml", "worker");
    const goDir = join(monorepo, "gateway");
    const rustDir = join(monorepo, "native", "core");
    mkdirSync(join(phpDir, "app", "Http"), { recursive: true });
    mkdirSync(join(pyDir, "src"), { recursive: true });
    mkdirSync(join(goDir, "cmd"), { recursive: true });
    mkdirSync(join(rustDir, "src"), { recursive: true });

    writeFileSync(join(monorepo, "tsconfig.json"), "{}");
    writeFileSync(join(phpDir, "composer.json"), "{}");
    writeFileSync(join(pyDir, "pyproject.toml"), "");
    writeFileSync(join(goDir, "go.mod"), "module example");
    writeFileSync(join(rustDir, "Cargo.toml"), "[package]\nname='core'");

    const registry = new LspServerRegistry();
    const phpRoot = registry.resolveRootForFile(join(phpDir, "app", "Http", "Controller.php"), monorepo);
    expect(phpRoot.spec?.languageId).toBe("php");
    expect(phpRoot.rootDir).toBe(phpDir);

    const pyRoot = registry.resolveRootForFile(join(pyDir, "src", "train.py"), monorepo);
    expect(pyRoot.spec?.languageId).toBe("python");
    expect(pyRoot.rootDir).toBe(pyDir);

    const goRoot = registry.resolveRootForFile(join(goDir, "cmd", "main.go"), monorepo);
    expect(goRoot.spec?.languageId).toBe("go");
    expect(goRoot.rootDir).toBe(goDir);

    const rustRoot = registry.resolveRootForFile(join(rustDir, "src", "lib.rs"), monorepo);
    expect(rustRoot.spec?.languageId).toBe("rust");
    expect(rustRoot.rootDir).toBe(rustDir);

    const tsRoot = walkUpProjectRoot(join(monorepo, "packages", "foo", "index.ts"), ["tsconfig.json"], monorepo);
    expect(tsRoot).toBe(monorepo);

    registry.disposeAll();
  });
});
