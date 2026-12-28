/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildSessionBaseToolsOverride } from "../../../node/resources/remoteExecution";

const createdDirs: string[] = [];

afterEach(() => {
  while (createdDirs.length > 0) {
    const dir = createdDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("buildSessionBaseToolsOverride read tool", () => {
  it("returns a sorted directory listing instead of throwing EISDIR when reading a directory", async () => {
    const root = mkdtempSync(join(tmpdir(), "ninide-read-dir-"));
    createdDirs.push(root);
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "manifest.json"), '{"name":"seo"}', "utf8");
    writeFileSync(join(root, "popup.js"), "console.log('ok');", "utf8");

    const tools = buildSessionBaseToolsOverride("session-test-dir", root);
    const dirRes = await tools.read.execute("call-dir", { path: root });

    expect(dirRes.details).toMatchObject({
      ok: true,
      kind: "directory",
      path: root,
      count: 3,
    });
    const text = dirRes.content.map((c: any) => c.text ?? "").join("\n");
    expect(text).toContain("src/");
    expect(text).toContain("manifest.json");
    expect(text).toContain("popup.js");

    const fileRes = await tools.read.execute("call-file", { path: join(root, "manifest.json") });
    const fileText = fileRes.content.map((c: any) => c.text ?? "").join("\n");
    expect(fileText).toContain('"name":"seo"');
  });
});
