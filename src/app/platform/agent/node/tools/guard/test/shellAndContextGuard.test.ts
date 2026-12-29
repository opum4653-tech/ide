/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { registerLoopBreaker } from "../runtime/loopBreaker";
import { registerFileContextGuard } from "../security/fileContextGuard";
import { detectPureReadOnlyShellAntiPattern } from "../security/shellAstGuard";

type HandlerFn = (event: any, ctx: any) => any;

function createMockExtension() {
  const handlers = new Map<string, HandlerFn[]>();
  return {
    on(event: string, fn: HandlerFn) {
      handlers.set(event, [...(handlers.get(event) ?? []), fn]);
    },
    async emit(eventName: string, event: any, ctx: any) {
      const fns = handlers.get(eventName) ?? [];
      let last: any;
      for (const fn of fns) {
        const res = await fn(event, ctx);
        if (res !== undefined) last = res;
      }
      return last;
    },
  };
}

describe("Brain guards (fileContextGuard, loopBreaker, shellAstGuard)", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it("tracks readBatch file reads in fileContextGuard and flags stale edits", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ninsor-guard-"));
    tempDirs.push(dir);
    const filePath = join(dir, "sample.py");
    writeFileSync(filePath, "a = 1\n", "utf8");

    const ext = createMockExtension();
    registerFileContextGuard(ext as never, dir);
    const ctx = { cwd: dir, sessionManager: { getSessionId: () => "sess-guard-1" } };

    await ext.emit("tool_result", { toolName: "readBatch", input: { items: [{ path: filePath }] } }, ctx);
    const freshCheck = await ext.emit("tool_call", { toolName: "edit", input: { path: filePath } }, ctx);
    expect(freshCheck).toBeUndefined();

    writeFileSync(filePath, "a = 200000\n", "utf8");
    const staleCheck = await ext.emit("tool_call", { toolName: "edit", input: { path: filePath } }, ctx);
    expect(staleCheck?.block).toBe(true);
    expect(staleCheck?.reason).toMatch(/Stale file context/i);
  });

  it("injects actionable Windows/scope recovery hints inside loopBreaker", async () => {
    const ext = createMockExtension();
    registerLoopBreaker(ext as never, process.cwd());
    const ctx = { cwd: process.cwd(), sessionManager: { getSessionId: () => "sess-loop-1" } };

    const escapeRes = await ext.emit(
      "tool_result",
      {
        toolName: "grep",
        isError: true,
        content: [{ type: "text", text: "Path escapes workspace root: C:/Users/Sajala/Downloads/imei" }],
      },
      ctx,
    );
    const hintText = String(escapeRes?.content?.at(-1)?.text ?? "");
    expect(hintText).toMatch(/Full Access/i);

    const enoentRes = await ext.emit(
      "tool_result",
      {
        toolName: "read",
        isError: true,
        content: [{ type: "text", text: "ENOENT: no such file or directory, open 'C:\\C:\\Users\\x'" }],
      },
      ctx,
    );
    const enoentHint = String(enoentRes?.content?.at(-1)?.text ?? "");
    expect(enoentHint).toMatch(/never \/C:/i);
  });

  it("still redirects trivial workspace shell scans while preserving redirection commands", () => {
    expect(detectPureReadOnlyShellAntiPattern('grep -n "foo" src/index.ts')).toMatch(/use instant in-process/i);
    expect(detectPureReadOnlyShellAntiPattern("cat foo.ts > out.txt")).toBeNull();
  });
});
