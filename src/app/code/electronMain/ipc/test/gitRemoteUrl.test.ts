/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { describe, expect, it } from "vitest";
import { gitRemoteWebUrl } from "../gitRemoteUrl";

describe("gitRemoteWebUrl", () => {
  it("converts SSH remotes to HTTPS and removes SSH-only credentials and ports", () => {
    expect(gitRemoteWebUrl("ssh://git@github.com:22/org/repo.git")).toBe(
      "https://github.com/org/repo",
    );
    expect(
      gitRemoteWebUrl("ssh://deploy:secret@git.example.com:2222/group/project.git?ignored#anchor"),
    ).toBe("https://git.example.com/group/project");
  });

  it("preserves existing SCP and HTTPS remote conversion", () => {
    expect(gitRemoteWebUrl("git@github.com:org/repo.git")).toBe("https://github.com/org/repo");
    expect(gitRemoteWebUrl("https://github.com/org/repo.git")).toBe("https://github.com/org/repo");
  });
});
