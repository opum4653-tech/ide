/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Context } from "@cordisjs/core";
import { mountTeam } from "@app/teamTeam";
import { afterEach, describe, expect, it } from "vitest";
import type { BrainSignalCategory } from "@app/storage";
import { ResourceLockManager, extractResourceLockKeys } from "../../../../node/host/core/resourceLocks";
import { verifyAndMergeWorktreeBranches } from "../../../../node/subagents/orchestration/swarm";
import { createExpectedReplyProcessor, ExpectedReplyTracker } from "../../../../node/brain/processors/expectedReply";

const tempDirs: string[] = [];

function makeTempDir(prefix = "app-p4-"): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    rmSync(tempDirs.pop()!, { recursive: true, force: true });
  }
});

describe("Phase 4 Multi-Agent Concurrency, Worktree Merge Gate & Expected Reply", () => {
  it("runs disjoint file edits concurrently while serializing colliding files and terminal commands", async () => {
    const locks = new ResourceLockManager();
    const events: string[] = [];

    expect(extractResourceLockKeys("read", { path: "src/a.ts" }, "C:/ws")).toEqual([]);
    expect(extractResourceLockKeys("bash", { command: "ls" }, "C:/ws")).toHaveLength(1);
    expect(extractResourceLockKeys("mcp__github__search", {}, "C:/ws")).toEqual(["mcp:github"]);

    let overlapDetected = false;
    let activeDisjoint = 0;
    await Promise.all([
      locks.withToolLocks("edit", { path: "src/alpha.ts" }, "C:/ws", async () => {
        activeDisjoint += 1;
        events.push("alpha:start");
        await new Promise((r) => setTimeout(r, 40));
        if (activeDisjoint === 2) overlapDetected = true;
        events.push("alpha:end");
        activeDisjoint -= 1;
      }),
      locks.withToolLocks("edit", { path: "src/beta.ts" }, "C:/ws", async () => {
        activeDisjoint += 1;
        events.push("beta:start");
        await new Promise((r) => setTimeout(r, 40));
        if (activeDisjoint === 2) overlapDetected = true;
        events.push("beta:end");
        activeDisjoint -= 1;
      }),
    ]);
    expect(overlapDetected).toBe(true);

    // Same-file edits must serialize FIFO (no concurrent start-start)
    const sameFileOrder: string[] = [];
    await Promise.all([
      locks.withToolLocks("edit", { path: "src/shared.ts" }, "C:/ws", async () => {
        sameFileOrder.push("1:start");
        await new Promise((r) => setTimeout(r, 25));
        sameFileOrder.push("1:end");
      }),
      locks.withToolLocks("write", { path: "src/shared.ts" }, "C:/ws", async () => {
        sameFileOrder.push("2:start");
        await new Promise((r) => setTimeout(r, 10));
        sameFileOrder.push("2:end");
      }),
    ]);
    expect(sameFileOrder).toEqual(["1:start", "1:end", "2:start", "2:end"]);
    expect(locks.heldLockCount).toBe(0);
  });

  it("validates worktree branch overlaps, merges clean branches, and rejects conflicting merges safely", async () => {
    const repo = makeTempDir("git-merge-gate-");
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });

    git("init");
    git("config", "user.email", "test@app.local");
    git("config", "user.name", "App Test");
    writeFileSync(join(repo, "base.txt"), "base\n");
    git("add", "base.txt");
    git("commit", "-m", "init");

    // Branch A modifies fileA.ts
    git("checkout", "-b", "worker-a");
    writeFileSync(join(repo, "fileA.ts"), "export const a = 1;\n");
    git("add", "fileA.ts");
    git("commit", "-m", "worker a");

    // Branch B modifies fileB.ts (clean relative to A)
    git("checkout", "-");
    git("checkout", "-b", "worker-b");
    writeFileSync(join(repo, "fileB.ts"), "export const b = 2;\n");
    git("add", "fileB.ts");
    git("commit", "-m", "worker b");

    // Branch C also modifies fileA.ts (overlap with worker-a!)
    git("checkout", "-");
    git("checkout", "-b", "worker-c");
    writeFileSync(join(repo, "fileA.ts"), "export const a = 999;\n");
    git("add", "fileA.ts");
    git("commit", "-m", "worker c conflicting");
    git("checkout", "-");

    const conflictCheck = await verifyAndMergeWorktreeBranches(repo, ["worker-a", "worker-c"], { dryRun: true });
    expect(conflictCheck.ok).toBe(false);
    expect(conflictCheck.conflicts.length).toBeGreaterThan(0);

    const cleanMerge = await verifyAndMergeWorktreeBranches(repo, ["worker-a", "worker-b"], { dryRun: false });
    expect(cleanMerge.ok).toBe(true);
    expect(cleanMerge.mergedBranches).toEqual(["worker-a", "worker-b"]);
    expect(readFileSync(join(repo, "fileA.ts"), "utf8")).toContain("const a = 1");
    expect(readFileSync(join(repo, "fileB.ts"), "utf8")).toContain("const b = 2");
  });

  it("spawns expanded specialist roles in Team and coordinates expected replies", async () => {
    const dbDir = makeTempDir("team-home-");
    const prevHome = process.env.APP_AGENT_HOME;
    process.env.APP_AGENT_HOME = dbDir;
    try {
      const ctx = new Context();
      const teamSvc = mountTeam(ctx as never);
      const team = await teamSvc.create("Audit and harden API", "large");
      expect(team.members.map((m) => m.role)).toEqual([
        "researcher",
        "planner",
        "coder",
        "security",
        "reviewer",
        "tester",
        "researcher",
        "planner",
      ]);
    } finally {
      if (prevHome === undefined) delete process.env.APP_AGENT_HOME;
      else process.env.APP_AGENT_HOME = prevHome;
    }

    const tracker = new ExpectedReplyTracker();
    tracker.expectReply({ threadId: "t-msg", targetId: "m-1", label: "team:security" });
    const processor = createExpectedReplyProcessor(tracker);

    const emitted: Array<{ category: BrainSignalCategory; tagName?: string; contents: string }> = [];
    await processor.processInputStep?.({
      threadId: "t-msg",
      sessionId: "s-msg",
      cwd: "C:/ws",
      runId: "r-1",
      retryCount: 0,
      stepIndex: 0,
      state: {},
      abort: () => {
        throw new Error("abort");
      },
      messages: [],
      sendSignal: async (sig) => {
        emitted.push(sig);
      },
    });
    expect(emitted).toHaveLength(1);
    expect(emitted[0]?.tagName).toBe("pendingAgentReplies");
    expect(emitted[0]?.contents).toContain("m-1");

    tracker.resolveReply("t-msg", "m-1", "Done");
    expect(tracker.listPending("t-msg")).toHaveLength(0);
  });
});
