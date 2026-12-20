/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { linkifyMarkdownPaths, stripCodeBlockFilepathComments } from "../fileLinkifier";

describe("fileLinkifier (Phase B)", () => {
  it("linkifies bare workspace paths with line anchors outside code fences and inline code", () => {
    const input = [
      "Check src/app/code/electronMain/mainWindow.ts:42, src/app/state/sessionStore.ts#L415-490 and packages/host/index.ts#L10.",
      "Keep `src/ignored/inline.ts` and [already](src/already.ts#L1) untouched.",
      "```ts",
      "// src/inside/fence.ts:99",
      "```",
    ].join("\n");

    const out = linkifyMarkdownPaths(input);
    expect(out).toContain("[mainWindow.ts:42](src/app/code/electronMain/mainWindow.ts#L42)");
    expect(out).toContain("[sessionStore.ts#L415-490](src/app/state/sessionStore.ts#L415-490)");
    expect(out).toContain("[index.ts#L10](packages/host/index.ts#L10)");
    expect(out).toContain("`src/ignored/inline.ts`");
    expect(out).toContain("[already](src/already.ts#L1)");
    expect(out).toContain("// src/inside/fence.ts:99");
  });

  it("strips leading filepath comments inside fenced code blocks", () => {
    const input = [
      "```ts",
      "// filepath: src/app.ts",
      "export const ok = true;",
      "```",
    ].join("\n");
    const out = stripCodeBlockFilepathComments(input);
    expect(out).toBe(["```ts", "export const ok = true;", "```"].join("\n"));
  });
});
