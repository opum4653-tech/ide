/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile, stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { createPatch } from "diff";

import { wrapIpcHandler } from "./wrap";
import { recordValue, requiredString } from "./validation";
import { listFileSnapshots, type FileSnapshot } from "../../../platform/agent/node/sessions/rewindSnapshot";
import { getAgentWorkerClient, shouldUseAgentWorkerProcess } from "../agent/workerClient";
import { agentHost, ensureAgentHostLoaded } from "./agent/agentHostProxy";

async function loadFileSnapshots(sessionId: string): Promise<FileSnapshot[]> {
  if (shouldUseAgentWorkerProcess()) {
    return getAgentWorkerClient().callWorker<FileSnapshot[]>("__listFileSnapshots", sessionId);
  }
  return listFileSnapshots(sessionId);
}

export interface ArtifactIndexEntry {
  path: string;
  name: string;
   
  revisions: number;
  firstTouchedAt: number;
  lastTouchedAt: number;
   
  lastKnownExists: boolean;
  tools: string[];
}

function groupByPath(entries: FileSnapshot[]): ArtifactIndexEntry[] {
  const byPath = new Map<string, ArtifactIndexEntry>();
  for (const entry of entries) {
    const existing = byPath.get(entry.path);
    if (!existing) {
      byPath.set(entry.path, {
        path: entry.path,
        name: entry.path.split(/[\\/]/).pop() || entry.path,
        revisions: 1,
        firstTouchedAt: entry.capturedAt,
        lastTouchedAt: entry.capturedAt,
        lastKnownExists: entry.exists,
        tools: [entry.tool],
      });
      continue;
    }
    existing.revisions += 1;
    existing.firstTouchedAt = Math.min(existing.firstTouchedAt, entry.capturedAt);
     
    existing.lastKnownExists = entry.exists;
    if (!existing.tools.includes(entry.tool)) existing.tools.push(entry.tool);
  }
  return [...byPath.values()].sort((a, b) => b.lastTouchedAt - a.lastTouchedAt);
}

export function registerArtifactsIpc(): void {
  wrapIpcHandler("artifacts:index", async (_e, args?: unknown) => {
    const input = (args ?? {}) as { sessionId?: unknown };
    const sessionId = requiredString(input.sessionId, "sessionId");
    const snapshots = await loadFileSnapshots(sessionId);
    return { sessionId, artifacts: groupByPath(snapshots), total: snapshots.length };
  });

  wrapIpcHandler("artifacts:history", async (_e, args: unknown) => {
    const input = recordValue(args, "artifacts:history payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const path = requiredString(input.path, "path");
    const snapshots = (await loadFileSnapshots(sessionId)).filter((entry) => entry.path === path);
    const current = await readCurrent(path);
    return {
      path,
      current,
      versions: snapshots.map((entry) => ({
        toolCallId: entry.toolCallId,
        promptId: entry.promptId,
        tool: entry.tool,
        exists: entry.exists,
         
        bytes: entry.exists ? Buffer.byteLength(entry.content ?? "", "utf8") : 0,
        capturedAt: entry.capturedAt,
      })),
    };
  });

  wrapIpcHandler("artifacts:restore", async (_e, args: unknown) => {
    const input = recordValue(args, "artifacts:restore payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const promptId = requiredString(input.promptId, "promptId");
    await ensureAgentHostLoaded();
    const hostWithRestore = agentHost as typeof agentHost & {
      restorePromptSnapshots?: (sid: string, pid: string) => Promise<{ ok: boolean; restored?: number }>;
    };
    if (typeof hostWithRestore.restorePromptSnapshots === "function") {
      const result = await hostWithRestore.restorePromptSnapshots(sessionId, promptId);
      return { ...result };
    }
    const { state: agentHostState, restoreFileSnapshots } = await (async () => {
      const [{ state }, { restoreFileSnapshots: restoreFn }] = await Promise.all([
        import("../../../platform/agent/node/agent/agentHost"),
        import("../../../platform/agent/node/sessions/rewindSnapshot"),
      ]);
      return { state, restoreFileSnapshots: restoreFn };
    })();
    const result = await restoreFileSnapshots(agentHostState, sessionId, promptId);
    return { ...result };
  });

  wrapIpcHandler("artifacts:diff", async (_e, args: unknown) => {
    const input = recordValue(args, "artifacts:diff payload");
    const path = requiredString(input.path, "path");
    const snapshotContent = typeof input.content === "string" ? input.content : null;
    const before = snapshotContent ?? "";
    const after = await readCurrent(path);
    const patch = createPatch(path, before, after, `a/${path}`, `b/${path}`);
    return { path, patch };
  });

  wrapIpcHandler("artifacts:brain-list", async (_e, args: unknown) => {
    const input = recordValue(args, "artifacts:brain-list payload");
    const sessionId = requiredString(input.sessionId, "sessionId");
    const { listBrainArtifacts } = await import("./brainArtifacts");
    return listBrainArtifacts(sessionId);
  });

  wrapIpcHandler("artifacts:brain-read", async (_e, args: unknown) => {
    const input = recordValue(args, "artifacts:brain-read payload");
    const path = requiredString(input.path, "path");
    const sessionId = typeof input.sessionId === "string" ? input.sessionId : undefined;
    const { readBrainArtifact } = await import("./brainArtifacts");
    return readBrainArtifact(path, sessionId);
  });

  wrapIpcHandler("artifacts:brain-save", async (_e, args: unknown) => {
    const input = recordValue(args, "artifacts:brain-save payload");
    const path = requiredString(input.path, "path");
    const content = typeof input.content === "string" ? input.content : "";
    const sessionId = typeof input.sessionId === "string" ? input.sessionId : undefined;
    const { saveBrainArtifact } = await import("./brainArtifacts");
    return saveBrainArtifact(path, content, sessionId);
  });

  wrapIpcHandler("secrets:submit", async (_e, args: unknown) => {
    const input = recordValue(args, "secrets:submit payload");
    const key = requiredString(input.key, "key");
    const value = requiredString(input.value, "value");
    const { saveVaultSecret } = await import("./sessionSecrets");
    return saveVaultSecret(key, value);
  });
}

async function readCurrent(path: string, cwd?: string): Promise<string> {
  const base = cwd || (await import("../../../platform/agent/node/agent/agentPaths")).defaultAgentWorkspaceDir();
  const absolute = resolve(isAbsolute(path) ? path : resolve(base, path));
  try {
    const info = await stat(absolute, { throwIfNoEntry: false });
    if (!info || !info.isFile()) return "";
    return await readFile(absolute, "utf8");
  } catch {
    return "";
  }
}
