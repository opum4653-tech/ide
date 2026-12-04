/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { runAgentEvalSuite } from "../eval/runner";

describe("NinIDE agent eval harness", () => {
  it("scores 100% across context, guard, router, and AST/LSP cases", async () => {
    const report = await runAgentEvalSuite(process.cwd());
    expect(report.outcomes.filter((o) => !o.passed)).toEqual([]);
    expect(report.failed).toBe(0);
    expect(report.passed).toBe(report.total);
    expect(report.score).toBe(100);
  }, 15_000);
});
