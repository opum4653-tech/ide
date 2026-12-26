/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { builtinNinsorExtensionFactories } from "../../../../../code/electronMain/host/ninsorAgent/ninsorAgentBuiltinFactories";
import type { ApplyCommandSandbox } from "../../../node/tools/fs/write/applyPatch";

function registerToolsForFactory(trustedCwd: string, sandbox?: ApplyCommandSandbox) {
  const tools = new Map<string, { execute: (id: string, params: unknown, signal?: AbortSignal, onUpdate?: unknown, ctx?: unknown) => Promise<{ content: Array<{ type: string; text: string }>; details: Record<string, unknown> }> }>();
  const factory = builtinNinsorExtensionFactories["app-apply-patch"](
    () => undefined,
    { trustedCwd, dryRun: false, ...(sandbox ? { sandbox } : {}) },
    {} as never,
  );
  factory({
    registerTool: (def: { name: string; execute: never }) => {
      tools.set(def.name, def as never);
    },
  } as never);
  return tools;
}

describe("app-apply-patch sandbox propagation", () => {
  const dirs: string[] = [];

  afterEach(() => {
    while (dirs.length > 0) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  it("propagates cfg.sandbox through builtinNinsorExtensionFactories and reports full enforcement accurately", async () => {
    const root = mkdtempSync(join(os.tmpdir(), "app-sandbox-"));
    dirs.push(root);

    const confineSpy = vi.fn(
      (_argv: readonly string[], _policy?: { mode?: string; workspaceRoot?: string }) => ({
        argv: [process.execPath, "-e", "process.stdout.write('confined-ok')"],
        enforcement: "full",
      }),
    );

    const tools = registerToolsForFactory(root, { confine: confineSpy });
    const applyCmdTool = tools.get("apply_command");
    expect(applyCmdTool).toBeDefined();

    const result = await applyCmdTool!.execute("c-1", { command: "echo ignored" });
    expect(confineSpy).toHaveBeenCalledTimes(1);
    expect(confineSpy.mock.calls[0]?.[1]).toEqual({ mode: "workspace-write", workspaceRoot: root });
    expect(result.content[0]?.text).toBe("confined-ok");
    expect(result.details.sandboxed).toBe(true);
  });

  it("fails closed when sandbox confinement errors unexpectedly and rejects out-of-root cwd", async () => {
    const root = mkdtempSync(join(os.tmpdir(), "app-sandbox-fail-"));
    dirs.push(root);

    const tools = registerToolsForFactory(root, {
      confine: () => {
        throw new Error("bwrap profile build failure");
      },
    });
    const applyCmdTool = tools.get("apply_command")!;

    const failRes = await applyCmdTool.execute("c-2", { command: "echo should-not-run" });
    expect(failRes.details.error).toBe("sandbox confinement failed");
    expect(failRes.details.sandboxed).toBe(false);

    const escapeRes = await applyCmdTool.execute("c-3", { command: "echo escape", cwd: "../outside" });
    expect(String(escapeRes.details.error)).toContain("Path escapes workspace root");
    expect(escapeRes.details.sandboxed).toBe(false);
  });
});
