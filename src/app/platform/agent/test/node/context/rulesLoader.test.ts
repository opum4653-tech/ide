/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { product } from "@app/product";
import { buildComposedAgentSystemPrompt } from "../../../node/context/promptBuilder";
import { loadWorkspaceRules } from "../../../node/context/rulesLoader";
import { recordFileEdit, resetWorkingMemory } from "../../../node/context/sessionTracker";

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("P2.7 Nested Subdirectory AGENTS.md & Rule Discovery", () => {
  it("loads root and ancestor subdirectory AGENTS.md matching active/edited files while ignoring unvisited sibling subtrees", async () => {
    const repo = makeTempDir("app-rules-");
    mkdirSync(join(repo, "packages", "billing", "src"), { recursive: true });
    mkdirSync(join(repo, "packages", "mobile"), { recursive: true });
    mkdirSync(join(repo, "packages", "billing", product.dataFolderName, "rules"), { recursive: true });

    writeFileSync(join(repo, "AGENTS.md"), "Root rule: preserve audit trails.\n", "utf8");
    writeFileSync(join(repo, "packages", "AGENTS.md"), "Packages rule: keep public exports typed.\n", "utf8");
    writeFileSync(
      join(repo, "packages", "billing", "AGENTS.md"),
      "Billing rule: use integer cents for money.\n",
      "utf8",
    );
    writeFileSync(
      join(repo, "packages", "billing", product.dataFolderName, "rules", "stripe.md"),
      "---\nglobs: packages/billing/**\n---\nVerify webhook HMAC signatures.\n",
      "utf8",
    );
    writeFileSync(join(repo, "packages", "mobile", "AGENTS.md"), "Mobile only rule.\n", "utf8");

    const docs = await loadWorkspaceRules(repo, [join(repo, "packages", "billing", "src", "invoice.ts")]);
    const sources = docs.map((d) => d.source);

    expect(sources).toContain("AGENTS.md");
    expect(sources).toContain("packages/AGENTS.md");
    expect(sources).toContain("packages/billing/AGENTS.md");
    expect(sources).toContain(`packages/billing/${product.dataFolderName}/rules/stripe.md`);
    expect(sources).not.toContain("packages/mobile/AGENTS.md");

    // promptBuilder includes nested rules automatically when WorkingMemory records an edited file
    resetWorkingMemory(repo);
    recordFileEdit(repo, join(repo, "packages", "billing", "src", "invoice.ts"));
    const composed = await buildComposedAgentSystemPrompt({
      baseCwd: repo,
      mode: "agent",
      promptText: "Check billing logic",
    });
    expect(composed).toContain("Billing rule: use integer cents for money.");
    expect(composed).not.toContain("Mobile only rule.");
    resetWorkingMemory(repo);
  });

  it("activates OpenHands keyword-triggered and path-triggered rules only when matched", async () => {
    const repo = makeTempDir("app-triggers-");
    mkdirSync(join(repo, product.dataFolderName, "rules"), { recursive: true });
    writeFileSync(
      join(repo, product.dataFolderName, "rules", "migrations.md"),
      "---\nkeywords: [migration, prisma]\n---\nAlways generate reversible SQL migrations.\n",
      "utf8",
    );
    writeFileSync(
      join(repo, product.dataFolderName, "rules", "styles.md"),
      "---\npaths: src/styles/**\n---\nUse centralized theme tokens.\n",
      "utf8",
    );

    const noPrompt = await loadWorkspaceRules(repo, [], "");
    expect(noPrompt.map((d) => d.source)).not.toContain(`${product.dataFolderName}/rules/migrations.md`);
    expect(noPrompt.map((d) => d.source)).not.toContain(`${product.dataFolderName}/rules/styles.md`);

    const matchedPrompt = await loadWorkspaceRules(repo, ["src/styles/main.css"], "Please create a prisma migration");
    expect(matchedPrompt.map((d) => d.source)).toContain(`${product.dataFolderName}/rules/migrations.md`);
    expect(matchedPrompt.map((d) => d.source)).toContain(`${product.dataFolderName}/rules/styles.md`);
  });
});
