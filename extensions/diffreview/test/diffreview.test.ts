/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { analyzeUnifiedDiffForDefects, formatDiffReviewMarkdown } from "../diffreview";

describe("diffreview extension", () => {
  it("detects unsafe sinks, empty catches, raw selects, and hardcoded hex outside globals.css", () => {
    const diff = [
      "+++ b/src/Demo.tsx",
      "@@ -10,0 +11,4 @@",
      "+const x = eval('1+1');",
      "+try { ok(); } catch {}",
      "+const ui = <select><option>a</option></select>;",
      "+const c = { color: '#ff0000' };",
    ].join("\n");

    const findings = analyzeUnifiedDiffForDefects(diff);
    expect(findings.length).toBe(4);
    expect(findings.map((f) => f.line)).toEqual([11, 12, 13, 14]);
    const md = formatDiffReviewMarkdown(findings);
    expect(md).toContain("src/Demo.tsx#L11");
  });
});
