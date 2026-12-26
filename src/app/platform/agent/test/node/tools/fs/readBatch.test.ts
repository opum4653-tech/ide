/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { join } from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it } from "vitest";
import { executeReadBatch, registerBoundedReadTool, registerReadBatchTool } from "../../../../node/tools/fs/read/readBatch";

describe("readBatch parallel file reader", () => {
  const dirs: string[] = [];

  afterEach(() => {
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true });
    }
  });

  it("reads multiple files and slices concurrently with isolated per-file errors", async () => {
    const dir = mkdtempSync(join(os.tmpdir(), "ninide-readbatch-"));
    dirs.push(dir);
    writeFileSync(join(dir, "a.ts"), "line1\nline2\nline3\nline4\n", "utf8");
    writeFileSync(join(dir, "b.ts"), "alpha\nbeta\n", "utf8");

    const { text, results } = await executeReadBatch(dir, [
      { path: "a.ts", offset: 2, limit: 2 },
      { path: "missing.ts" },
      { path: "../escape.ts" },
      { path: "b.ts" },
    ]);

    expect(results).toHaveLength(4);
    expect(results[0]).toMatchObject({
      path: "a.ts",
      ok: true,
      startLine: 2,
      endLine: 3,
      content: "2| line2\n3| line3",
    });
    expect(results[1].ok).toBe(false);
    expect(results[2].ok).toBe(false);
    expect(results[3]).toMatchObject({
      path: "b.ts",
      ok: true,
      startLine: 1,
      content: expect.stringContaining("1| alpha"),
    });
    expect(text).toContain("=== a.ts (L2-L3/5) ===");
    expect(text).toContain("=== missing.ts [ERROR] ===");
  });

  it("processes batches exceeding 20 files without truncation via adaptive concurrency", async () => {
    const dir = mkdtempSync(join(os.tmpdir(), "ninide-readbatch-unbounded-"));
    dirs.push(dir);
    writeFileSync(join(dir, "one.txt"), "hi", "utf8");

    const items = Array.from({ length: 25 }, () => ({ path: "one.txt" }));
    const { results } = await executeReadBatch(dir, items);
    expect(results).toHaveLength(25);
    expect(results.every((r) => r.ok)).toBe(true);
  });

  it("uses runtime ctx.cwd when baseCwd is stale and safely reads >512KB JS bundles with minified-line truncation", async () => {
    const staleDefaultDir = mkdtempSync(join(os.tmpdir(), "ninide-readbatch-stale-"));
    const activeRepoDir = mkdtempSync(join(os.tmpdir(), "ninide-readbatch-active-"));
    dirs.push(staleDefaultDir, activeRepoDir);

    const longLine = `const bundle = "${"x".repeat(2200)}";`;
    const bigContent = [longLine, ...Array.from({ length: 500 }, (_, i) => `// line ${i} ${"y".repeat(1400)}`)].join("\n");
    expect(Buffer.byteLength(bigContent, "utf8")).toBeGreaterThan(512 * 1024);
    writeFileSync(join(activeRepoDir, "popup.js"), bigContent, "utf8");

    let registeredExecute: ((id: string, params: Record<string, unknown>, signal?: AbortSignal, onUpdate?: unknown, ctx?: unknown) => Promise<{ content: Array<{ type: string; text: string }> }>) | undefined;
    const fakePi = {
      registerTool(def: { name: string; execute: typeof registeredExecute }) {
        if (def.name === "readBatch") registeredExecute = def.execute;
      },
      on() {},
    } as unknown as ExtensionAPI;

    registerReadBatchTool(fakePi, staleDefaultDir);
    const out = await registeredExecute!(
      "tc-1",
      { items: [{ path: join(activeRepoDir, "popup.js"), offset: 1, limit: 5 }] },
      undefined,
      undefined,
      { cwd: activeRepoDir },
    );

    expect(out.content[0]?.text).not.toContain("Path escapes workspace root");
    expect(out.content[0]?.text).not.toContain("exceeds 512KB");
    expect(out.content[0]?.text).toContain("chars truncated");
  });

  it("caps single-line minified JS bundles in registerBoundedReadTool so 44KB lines cannot blow up LLM context", async () => {
    const activeDir = mkdtempSync(join(os.tmpdir(), "ninide-bounded-read-"));
    dirs.push(activeDir);
    const minified = `const runtime="${"a".repeat(25_000)}";\nconst tail="${"b".repeat(12_000)}";\n`;
    writeFileSync(join(activeDir, "serviceWorker.js"), minified, "utf8");

    let registeredRead: ((id: string, params: Record<string, unknown>, signal?: AbortSignal, onUpdate?: unknown, ctx?: unknown) => Promise<{ content: Array<{ type: string; text: string }> }>) | undefined;
    const fakePi = {
      registerTool(def: { name: string; execute: typeof registeredRead }) {
        if (def.name === "read") registeredRead = def.execute;
      },
      on() {},
    } as unknown as ExtensionAPI;

    registerBoundedReadTool(fakePi, activeDir);
    const out = await registeredRead!(
      "tc-read-min",
      { path: "serviceWorker.js", offset: 1, limit: 10 },
      undefined,
      undefined,
      { cwd: activeDir },
    );

    const text = out.content[0]?.text ?? "";
    expect(text.length).toBeLessThan(6_000);
    expect(text).toContain("chars truncated; use grep to inspect minified lines");
  });

  it("attaches clamped details.lineRange from registerBoundedReadTool for offset slices and EOF limits", async () => {
    const activeDir = mkdtempSync(join(os.tmpdir(), "ninide-bounded-read-range-"));
    dirs.push(activeDir);
    const lines = Array.from({ length: 12 }, (_, idx) => `const line${idx + 1} = ${idx + 1};`).join("\n");
    writeFileSync(join(activeDir, "sample.ts"), lines, "utf8");

    let registeredRead:
      | ((
          id: string,
          params: Record<string, unknown>,
          signal?: AbortSignal,
          onUpdate?: unknown,
          ctx?: unknown,
        ) => Promise<{
          content: Array<{ type: string; text: string }>;
          details?: { lineRange?: { startLine: number; endLine: number } };
        }>)
      | undefined;
    const fakePi = {
      registerTool(def: { name: string; execute: typeof registeredRead }) {
        if (def.name === "read") registeredRead = def.execute;
      },
      on() {},
    } as unknown as ExtensionAPI;

    registerBoundedReadTool(fakePi, activeDir);

    const slice = await registeredRead!(
      "tc-range-slice",
      { path: "sample.ts", offset: 3, limit: 5 },
      undefined,
      undefined,
      { cwd: activeDir },
    );
    expect(slice.details?.lineRange).toEqual({ startLine: 3, endLine: 7 });

    const clamped = await registeredRead!(
      "tc-range-eof",
      { path: "sample.ts", offset: 9, limit: 100 },
      undefined,
      undefined,
      { cwd: activeDir },
    );
    expect(clamped.details?.lineRange).toEqual({ startLine: 9, endLine: 12 });
  });

  it("returns a sorted directory listing from the registered read override instead of EISDIR", async () => {
    const dir = mkdtempSync(join(os.tmpdir(), "ninide-bounded-read-dir-"));
    dirs.push(dir);
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "manifest.json"), '{"name":"seo"}', "utf8");
    writeFileSync(join(dir, "popup.js"), "console.log('ok');", "utf8");

    let registeredRead:
      | ((
          id: string,
          params: Record<string, unknown>,
          signal?: AbortSignal,
          onUpdate?: unknown,
          ctx?: unknown,
        ) => Promise<{ content: Array<{ type: string; text: string }>; details?: Record<string, unknown> }>)
      | undefined;
    const fakePi = {
      registerTool(def: { name: string; execute: typeof registeredRead }) {
        if (def.name === "read") registeredRead = def.execute;
      },
      on() {},
    } as unknown as ExtensionAPI;

    registerBoundedReadTool(fakePi, dir);
    const res = await registeredRead!("tc-dir", { path: dir }, undefined, undefined, { cwd: dir });
    expect(res.details).toMatchObject({ ok: true, kind: "directory", count: 3 });
    const text = res.content[0]?.text ?? "";
    expect(text).toContain("src/");
    expect(text.indexOf("src/")).toBeLessThan(text.indexOf("manifest.json"));

    const rel = await registeredRead!("tc-dir-rel", { path: "." }, undefined, undefined, { cwd: dir });
    expect(rel.details).toMatchObject({ ok: true, kind: "directory" });
  });
});
