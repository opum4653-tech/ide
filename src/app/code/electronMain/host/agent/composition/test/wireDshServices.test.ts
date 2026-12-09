/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDshGoalsExtension, dshGoalState } from "@app/dsh-core";
import { disposeBrainHost, initBrainHost } from "../../brain";
import { bindBrainGoalSync, wireDshServices } from "../wireDshServices";
import { createDefaultAgentHostState } from "../../mainAgent/core/defaultState";

describe("dshCore <-> Brain DurableGoalStore bidirectional synchronization", () => {
  const dirs: string[] = [];
  let unbind: (() => void) | null = null;

  afterEach(async () => {
    unbind?.();
    unbind = null;
    dshGoalState.clear();
    await disposeBrainHost();
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it("synchronizes forward (dshRemotes & goals.* commands -> goalStore) and preserves done status on complete", async () => {
    const tmpDir = mkdtempSync(join(os.tmpdir(), "app-dsh-sync-"));
    dirs.push(tmpDir);

    const brain = await initBrainHost({
      getModelRuntime: () => null,
      dbPath: join(tmpDir, "brain.sqlite"),
    });

    const provided = new Map<string, unknown>();
    const context = {
      provide: (name: string, value: unknown) => {
        provided.set(name, value);
      },
      get: (name: string) => provided.get(name),
    };
    provided.set("sessionFallbackKey", "thread-1");

    wireDshServices({ context: context as never, state: createDefaultAgentHostState() });
    unbind = bindBrainGoalSync(brain);

    const commands = new Map<string, (args?: unknown) => Promise<unknown>>();
    const api = {
      context: { get: (name: string) => provided.get(name) },
      registerCommand: (spec: { name: string; handler: (args?: unknown) => Promise<unknown> }) => {
        commands.set(spec.name, spec.handler);
      },
    };
    createDshGoalsExtension(api as never);

    const created = (await commands.get("goals.create")!({ objective: "Ship P1.8", maxGoalRounds: 5 })) as {
      ref: { id: string; revision: number };
    };
    expect(brain.goalStore.getObjective("thread-1")?.objective).toBe("Ship P1.8");
    expect(brain.goalStore.getObjective("thread-1")?.maxRuns).toBe(5);
    expect(dshGoalState.get("thread-1")?.objective).toBe("Ship P1.8");

    const edited = (await commands.get("goals.edit")!({
      id: created.ref.id,
      revision: created.ref.revision,
      objective: "Ship P1.8 Bidirectional",
    })) as { revision: number };
    expect(brain.goalStore.getObjective("thread-1")?.objective).toBe("Ship P1.8 Bidirectional");
    expect(dshGoalState.get("thread-1")?.objective).toBe("Ship P1.8 Bidirectional");

    const completed = (await commands.get("goals.complete")!({
      id: created.ref.id,
      revision: edited.revision,
    })) as { phase: string };
    expect(completed.phase).toBe("complete");
    expect(dshGoalState.get("thread-1")?.phase).toBe("complete");
    // Completion must persist "done" in goalStore rather than wiping goal history
    expect(brain.goalStore.getObjective("thread-1")?.status).toBe("done");
  });

  it("synchronizes reverse mutations from goalStore (setObjective, commitEvaluation, clearObjective) to dshGoalState", async () => {
    const tmpDir = mkdtempSync(join(os.tmpdir(), "app-dsh-rev-"));
    dirs.push(tmpDir);

    const brain = await initBrainHost({
      getModelRuntime: () => null,
      dbPath: join(tmpDir, "brain.sqlite"),
    });
    unbind = bindBrainGoalSync(brain);

    const entry = await brain.goalStore.setObjective("thread-2", {
      objective: "Verify reverse sync",
      maxRuns: 8,
    });
    expect(dshGoalState.get("thread-2")?.objective).toBe("Verify reverse sync");
    expect(dshGoalState.get("thread-2")?.phase).toBe("active");
    expect(dshGoalState.get("thread-2")?.activation).toBe("armed");

    await brain.goalStore.commitEvaluation("thread-2", entry.revision, entry.value.id, {
      ...entry.value,
      runsUsed: 2,
      status: "done",
      updatedAt: Date.now(),
    });
    expect(dshGoalState.get("thread-2")?.phase).toBe("complete");
    expect(dshGoalState.get("thread-2")?.roundsStarted).toBe(2);
    expect(dshGoalState.get("thread-2")?.activation).toBe("disarmed");

    await brain.goalStore.clearObjective("thread-2");
    expect(dshGoalState.has("thread-2")).toBe(false);
  });
});
