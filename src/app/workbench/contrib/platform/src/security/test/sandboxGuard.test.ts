/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { checkFileAccess, checkProcessAccess, matchGlob } from "../sandboxGuard";

describe("sandboxGuard minimatch migration", () => {
  it("matches case-insensitive Windows and POSIX glob patterns safely", () => {
    expect(matchGlob("C:/Users/Test/.ssh/id_rsa", "**/.ssh/**")).toBe(true);
    expect(matchGlob("C:\\Users\\Test\\.ENV.local", "**/.env*")).toBe(true);
    expect(matchGlob("C:/repo/src/index.ts", "**/.env*")).toBe(false);
    expect(checkFileAccess("C:/Users/Test/.ssh/id_ed25519")).toBe("deny");
    expect(checkProcessAccess("C:\\Windows\\System32\\cmd.exe")).not.toBe("deny");
  });
});
