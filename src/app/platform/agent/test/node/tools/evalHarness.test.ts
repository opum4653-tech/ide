/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { runAgentEvalSuite } from "../../../node/tools/eval/runner";

describe("App agent eval harness", () => {
  it("scores 100% across context, guard, router, and AST/LSP cases", async () => {
    const report = await runAgentEvalSuite(process.cwd());
    expect(report.outcomes.filter((o) => !o.passed)).toEqual([]);
    expect(report.failed).toBe(0);
    expect(report.passed).toBe(report.total);
    expect(report.score).toBe(100);
  }, 15_000);

  it("is repeatable across 3 runs with identical per-case outcomes", async () => {
    const perRunSignatures: string[][] = [];
    for (let run = 0; run < 3; run += 1) {
      const report = await runAgentEvalSuite(process.cwd());
      expect(report.failed).toBe(0);
      perRunSignatures.push(report.outcomes.map((o) => `${o.id}:${o.passed ? "pass" : "fail"}`));
    }
    expect(perRunSignatures[0].length).toBeGreaterThan(0);
    expect(perRunSignatures[1]).toEqual(perRunSignatures[0]);
    expect(perRunSignatures[2]).toEqual(perRunSignatures[0]);
  }, 45_000);
});
