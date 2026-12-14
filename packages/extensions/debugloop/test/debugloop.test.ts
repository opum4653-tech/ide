/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { debugTagToken, injectDebugLogTags, stripDebugLogTags } from "../debugloop";

describe("debugloop extension", () => {
  it("inserts tagged temporary logs matching file comment syntax and strips them cleanly", () => {
    expect(debugTagToken("app.py")).toBe("# __dbg__");
    expect(debugTagToken("app.ts")).toBe("// __dbg__");

    const source = "function run(x: number) {\n  return x + 1;\n}";
    const injected = injectDebugLogTags(source, "app.ts", [{ line: 2, statement: "console.debug(x);" }]);
    expect(injected.insertedCount).toBe(1);
    expect(injected.content).toContain("console.debug(x); // __dbg__");

    const cleaned = stripDebugLogTags(injected.content);
    expect(cleaned.removedCount).toBe(1);
    expect(cleaned.content).toBe(source);
  });
});
