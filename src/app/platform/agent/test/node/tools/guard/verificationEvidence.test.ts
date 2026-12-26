/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { classifyVerificationEvidence } from "../../../../node/tools/guard/verify/verificationEvidence";
import { registerPostEditVerify } from "../../../../node/tools/guard/verify/postEditVerify";
import {
  getWorkingMemorySnapshot,
  recordFileEdit,
  recordVerification,
  resetWorkingMemory,
} from "../../../../../../code/electronMain/host/context/sessionTracker";
import { CriticGateEvaluator } from "../../../../node/brain/evals/criticGate";
import { createWorkspaceVerificationScorer, TaskCompletionEvaluator } from "../../../../node/brain/evals/taskCompletion";
import { createBrainStorageFromDriver } from "../../../../node/brain/runtimeStore";
import { openStorage, closeStorage, type OpenStorageResult } from "@app/storage";

describe("verificationEvidence", () => {
  const workdirs: string[] = [];

  afterEach(() => {
    resetWorkingMemory();
    while (workdirs.length > 0) {
      const dir = workdirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  function makeRepo(name = "nin-verif-"): string {
    const dir = mkdtempSync(join(tmpdir(), name));
    workdirs.push(dir);
    return dir;
  }

  it("rejects all command-string and shell pipeline false positives", () => {
    const cwd = "C:/workspace/repo";

    // 1. echo "npm test passed"
    expect(
      classifyVerificationEvidence({
        toolName: "bash",
        input: { command: 'echo "npm test passed"' },
        isError: false,
        activeCwd: cwd,
      }).isVerification,
    ).toBe(false);

    // 2. echo "build successful" and PowerShell Write-Output
    expect(
      classifyVerificationEvidence({
        toolName: "bash",
        input: { command: 'echo "build successful"' },
        isError: false,
        activeCwd: cwd,
      }).isVerification,
    ).toBe(false);
    expect(
      classifyVerificationEvidence({
        toolName: "powershell",
        input: { script: 'Write-Output "vitest build successful"' },
        isError: false,
        activeCwd: cwd,
      }).isVerification,
    ).toBe(false);

    // 3. npm test with non-zero exit
    const nonZero = classifyVerificationEvidence({
      toolName: "bash",
      input: { command: "npm test" },
      details: { exitCode: 1 },
      isError: false,
      activeCwd: cwd,
    });
    expect(nonZero.isVerification).toBe(true);
    expect(nonZero.ok).toBe(false);

    const errRun = classifyVerificationEvidence({
      toolName: "bash",
      input: { command: "npm test" },
      isError: true,
      activeCwd: cwd,
    });
    expect(errRun.isVerification).toBe(true);
    expect(errRun.ok).toBe(false);

    // 4. npm test; echo SUCCESS (semicolon masks non-zero exit code)
    const semicolonMasked = classifyVerificationEvidence({
      toolName: "bash",
      input: { command: "npm test; echo SUCCESS" },
      details: { exitCode: 0 },
      isError: false,
      activeCwd: cwd,
    });
    expect(semicolonMasked.ok).toBe(false);

    const pwshSemicolon = classifyVerificationEvidence({
      toolName: "powershell",
      input: { command: 'npx vitest run; Write-Host "SUCCESS"' },
      details: { exitCode: 0 },
      isError: false,
      activeCwd: cwd,
    });
    expect(pwshSemicolon.ok).toBe(false);

    // 5. npm test || true and unguarded pipe
    expect(
      classifyVerificationEvidence({
        toolName: "bash",
        input: { command: "npm test || true" },
        details: { exitCode: 0 },
        isError: false,
        activeCwd: cwd,
      }).ok,
    ).toBe(false);
    expect(
      classifyVerificationEvidence({
        toolName: "powershell",
        input: { script: "vitest run | Select-Object -Last 5" },
        details: { exitCode: 0 },
        isError: false,
        activeCwd: cwd,
      }).ok,
    ).toBe(false);

    // 6. # npm test comment only
    expect(
      classifyVerificationEvidence({
        toolName: "bash",
        input: { command: "# npm test" },
        isError: false,
        activeCwd: cwd,
      }).isVerification,
    ).toBe(false);

    // 7. quoted "tsc --noEmit" never executed
    expect(
      classifyVerificationEvidence({
        toolName: "bash",
        input: { command: '"tsc --noEmit"' },
        isError: false,
        activeCwd: cwd,
      }).isVerification,
    ).toBe(false);

    // 8. timed-out test run
    expect(
      classifyVerificationEvidence({
        toolName: "bash",
        input: { command: "npx vitest run" },
        details: { timedOut: true },
        isError: false,
        activeCwd: cwd,
      }).ok,
    ).toBe(false);
    expect(
      classifyVerificationEvidence({
        toolName: "bash",
        input: { command: "npx vitest run" },
        content: [{ type: "text", text: "Command timed out after 30s" }],
        isError: false,
        activeCwd: cwd,
      }).ok,
    ).toBe(false);

    // 9. cancelled/aborted test run
    expect(
      classifyVerificationEvidence({
        toolName: "bash",
        input: { command: "npx vitest run" },
        details: { aborted: true },
        isError: false,
        activeCwd: cwd,
      }).ok,
    ).toBe(false);
    expect(
      classifyVerificationEvidence({
        toolName: "bash",
        input: { command: "npx vitest run" },
        details: { cancelled: true },
        isError: false,
        activeCwd: cwd,
      }).ok,
    ).toBe(false);

    // 10. verification from another workspace
    expect(
      classifyVerificationEvidence({
        toolName: "bash",
        input: { command: "npm test", cwd: "C:/other/project" },
        details: { exitCode: 0 },
        isError: false,
        activeCwd: cwd,
      }).isVerification,
    ).toBe(false);
    expect(
      classifyVerificationEvidence({
        toolName: "bash",
        input: { command: "cd C:/other/project && npm test" },
        details: { exitCode: 0 },
        isError: false,
        activeCwd: cwd,
      }).isVerification,
    ).toBe(false);

    // 12. sub-agent claim without actual executed verification steps
    expect(
      classifyVerificationEvidence({
        toolName: "executionSubagent",
        input: { goal: "Run npm test and confirm everything passes" },
        details: { ok: true, steps: [] },
        isError: false,
        activeCwd: cwd,
      }).isVerification,
    ).toBe(false);
    expect(
      classifyVerificationEvidence({
        toolName: "executionSubagent",
        input: { goal: "Run vitest" },
        details: { ok: true, steps: [{ command: 'echo "vitest passed"', exitCode: 0 }] },
        isError: false,
        activeCwd: cwd,
      }).isVerification,
    ).toBe(false);
  });

  it("accepts genuine passed verification executions within the workspace", () => {
    const cwd = "C:/workspace/repo";

    expect(
      classifyVerificationEvidence({
        toolName: "bash",
        input: { command: "npm test" },
        details: { exitCode: 0 },
        isError: false,
        activeCwd: cwd,
      }),
    ).toMatchObject({ isVerification: true, ok: true });

    expect(
      classifyVerificationEvidence({
        toolName: "bash",
        input: { command: "cd packages/core && npx vitest run" },
        details: { exitCode: 0 },
        isError: false,
        activeCwd: cwd,
      }),
    ).toMatchObject({ isVerification: true, ok: true });

    expect(
      classifyVerificationEvidence({
        toolName: "bash",
        input: { command: "set -o pipefail && vitest run | tee test.log" },
        details: { exitCode: 0 },
        isError: false,
        activeCwd: cwd,
      }),
    ).toMatchObject({ isVerification: true, ok: true });

    expect(
      classifyVerificationEvidence({
        toolName: "powershell",
        input: { command: "pnpm run typecheck && pnpm run build" },
        details: { exitCode: 0 },
        isError: false,
        activeCwd: cwd,
      }),
    ).toMatchObject({ isVerification: true, ok: true });

    expect(
      classifyVerificationEvidence({
        toolName: "executionSubagent",
        input: { goal: "Verify build" },
        details: {
          ok: true,
          steps: [
            { command: "npx tsc --noEmit", exitCode: 0 },
            { command: "npx vitest run", exitCode: 0 },
          ],
        },
        isError: false,
        activeCwd: cwd,
      }),
    ).toMatchObject({ isVerification: true, ok: true });
  });

  it("detects stale verification when edits occur after an earlier test run (#11)", async () => {
    const repo = makeRepo();
    const dbDir = makeRepo("nin-db-");
    const opened: OpenStorageResult = await openStorage({ filePath: join(dbDir, "brain.sqlite"), appVersion: "test" });
    try {
      const bundle = createBrainStorageFromDriver(opened.driver);
      recordVerification(repo, { tool: "bash", target: "npm test", ok: true });
      // Same-tick subsequent edit must still invalidate the earlier verification
      recordFileEdit(repo, join(repo, "src", "app.ts"));

      const critic = new CriticGateEvaluator(bundle.ops);
      const criticVerdict = await critic.evaluate({
        sessionId: "s1",
        threadId: "t1",
        runId: "r1",
        cwd: repo,
        lastAssistantText: "Updated app.ts and earlier tests passed.",
        messages: [],
      });
      expect(criticVerdict.passed).toBe(false);
      expect(criticVerdict.missingChecks.some((c) => /stale/i.test(c))).toBe(true);

      const completion = new TaskCompletionEvaluator(bundle.ops, [
        createWorkspaceVerificationScorer(),
      ]);
      const completionRes = await completion.evaluate({
        sessionId: "s1",
        threadId: "t1",
        cwd: repo,
        lastAssistantText: "Updated app.ts.",
        messages: [],
      });
      expect(completionRes.complete).toBe(false);
      expect(completionRes.feedback).toMatch(/stale/i);

      // Re-verifying after the latest edit restores pass state
      recordVerification(repo, { tool: "bash", target: "npm test", ok: true });
      const criticAfter = await critic.evaluate({
        sessionId: "s1",
        threadId: "t1",
        runId: "r2",
        cwd: repo,
        lastAssistantText: "Updated app.ts and verified with npm test (all passing).",
        messages: [],
      });
      expect(criticAfter.passed).toBe(true);
      const completionAfter = await completion.evaluate({
        sessionId: "s1",
        threadId: "t1",
        cwd: repo,
        lastAssistantText: "Verified.",
        messages: [],
      });
      expect(completionAfter.complete).toBe(true);
    } finally {
      await closeStorage(opened);
    }
  });

  it("wires postEditVerify hook so echoed strings never count as verification", async () => {
    const repo = makeRepo();
    const handlers = new Map<string, (ev: unknown, ctx: unknown) => Promise<unknown>>();
    const fakePi = {
      on(name: string, fn: (ev: unknown, ctx: unknown) => Promise<unknown>) {
        handlers.set(name, fn);
      },
    };
    registerPostEditVerify(fakePi as never, repo);
    const onToolResult = handlers.get("tool_result");
    expect(onToolResult).toBeTypeOf("function");

    await onToolResult!(
      {
        toolName: "edit",
        input: { path: "src/index.ts" },
        isError: false,
      },
      { cwd: repo },
    );
    await onToolResult!(
      {
        toolName: "bash",
        input: { command: 'echo "npm test passed"' },
        details: { exitCode: 0 },
        isError: false,
      },
      { cwd: repo },
    );

    const snapAfterFake = getWorkingMemorySnapshot(repo);
    expect(snapAfterFake.editedFiles).toHaveLength(1);
    expect(snapAfterFake.verifications).toHaveLength(0);

    await onToolResult!(
      {
        toolName: "bash",
        input: { command: "npx vitest run" },
        details: { exitCode: 0 },
        isError: false,
      },
      { cwd: repo },
    );
    const snapAfterReal = getWorkingMemorySnapshot(repo);
    expect(snapAfterReal.verifications).toHaveLength(1);
    expect(snapAfterReal.verifications[0]!.ok).toBe(true);
  });
});
