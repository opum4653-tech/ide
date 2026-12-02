/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";

import { resolveFileIcon } from "./fileIcons";

describe("Seti file icon mappings", () => {
  it("uses filename and extension mappings for common files", () => {
    expect(resolveFileIcon("tsconfig.json").dark.id).toBe("_tsconfig");
    expect(resolveFileIcon("main.py").dark.id).toBe("_python");
    expect(resolveFileIcon("index.php").dark.id).toBe("_php");
    expect(resolveFileIcon("photo.png").dark.id).toBe("_image");
  });

  it("prefers the longest matching compound extension", () => {
    expect(resolveFileIcon("sample.spec.ts").dark.id).toBe("_typescript_1");
  });

  it("uses the theme default for unknown extensions", () => {
    expect(resolveFileIcon("unknown.filetype").dark.id).toBe("_default");
    expect(resolveFileIcon("unknown.filetype").light.id).toBe("_default_light");
  });
});
