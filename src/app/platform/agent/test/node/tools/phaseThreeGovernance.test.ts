/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { PermissionRule } from "@app/authPermission";
import { evaluateWildcardPermission, intersectPermissionRules } from "../../../node/permissions/permissionRules";
import { computeSessionDiagnosticDelta } from "../../../node/tools/guard/verify/postEditVerify";
import { MultiPerspectiveReviewer } from "../../../node/brain/evals/multiPerspective";

describe("Phase 3 — Wildcard Permissions, Diagnostic Delta & Oracle Review", () => {
  it("resolves specific allow rules over broad defaults while blocking parent-denied subagent escalation", () => {
    const parentRules: PermissionRule[] = [
      { action: "ask", tool: "powershell", pattern: "*" },
      { action: "allow", tool: "powershell", pattern: "npm run test*" },
      { action: "deny", tool: "powershell", pattern: "*rm -rf*" },
    ];

    expect(evaluateWildcardPermission(parentRules, "powershell", "npm run test:unit")?.action).toBe("allow");
    expect(evaluateWildcardPermission(parentRules, "powershell", "git status")?.action).toBe("ask");
    expect(evaluateWildcardPermission(parentRules, "powershell", "rm -rf /")?.action).toBe("deny");

    const childAttempt: PermissionRule[] = [
      { action: "allow", tool: "powershell", pattern: "*rm -rf*" },
      { action: "allow", tool: "powershell", pattern: "git push*" },
    ];
    const intersected = intersectPermissionRules(parentRules, childAttempt);
    expect(evaluateWildcardPermission(intersected, "powershell", "rm -rf /")?.action).toBe("deny");
    expect(evaluateWildcardPermission(intersected, "powershell", "git push origin main")?.action).toBe("ask");
  });

  it("computes newly introduced vs resolved diagnostics per file edit", () => {
    const fileA = resolve("src/a.ts");
    const baseline = computeSessionDiagnosticDelta("s-diag", [fileA], [`${fileA}:10:2 TS2322: Old error`]);
    expect(baseline.introduced).toEqual([`${fileA}:10:2 TS2322: Old error`]);

    const afterEdit = computeSessionDiagnosticDelta("s-diag", [fileA], [
      `${fileA}:10:2 TS2322: Old error`,
      `${fileA}:22:5 TS2304: New missing symbol`,
    ]);
    expect(afterEdit.introduced).toEqual([`${fileA}:22:5 TS2304: New missing symbol`]);
    expect(afterEdit.resolvedCount).toBe(0);

    const fixedAll = computeSessionDiagnosticDelta("s-diag", [fileA], []);
    expect(fixedAll.introduced).toEqual([]);
    expect(fixedAll.resolvedCount).toBe(2);
  });

  it("routes Oracle consultations cleanly through coordinator preference", async () => {
    const seenRoles: Array<{ role?: string; preferDistinctModel?: boolean }> = [];
    const reviewer = new MultiPerspectiveReviewer(async (req) => {
      seenRoles.push({ role: req.role, preferDistinctModel: req.preferDistinctModel });
      return "Use HostPorts across worker boundary.";
    });
    const out = await reviewer.consultOracle("How should worker call desktop capture?");
    expect(out.verdict).toBe("pass");
    expect(out.recommendation).toContain("HostPorts");
    expect(seenRoles).toEqual([{ role: "coordinator", preferDistinctModel: true }]);
  });
});
