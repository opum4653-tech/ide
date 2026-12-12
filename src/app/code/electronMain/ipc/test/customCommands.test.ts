/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readCommandsFromDir, readWorkspacePromptFiles } from "../customCommands";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "workspace-prompt-files-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

describe("workspace prompt files", () => {
  it("imports valid .prompt.md files as project slash commands", async () => {
    const cwd = makeTempDir();
    const promptsDir = join(cwd, ".github", "prompts");
    mkdirSync(promptsDir, { recursive: true });
    writeFileSync(
      join(promptsDir, "review-diff.prompt.md"),
      "---\ndescription: Review changed code.\nargument-hint: Add paths or a focus area.\n---\nInspect the changes for correctness.\n",
      "utf8",
    );
    writeFileSync(join(promptsDir, "ignored.md"), "Not a prompt file.", "utf8");
    writeFileSync(
      join(promptsDir, "invalid name.prompt.md"),
      "Invalid slash command name.",
      "utf8",
    );

    await expect(readWorkspacePromptFiles(cwd)).resolves.toMatchObject([
      {
        name: "review-diff",
        description: "Review changed code.",
        argumentHint: "Add paths or a focus area.",
        isPromptFile: true,
        template: "Inspect the changes for correctness.",
        scope: "project",
        filePath: join(promptsDir, "review-diff.prompt.md"),
      },
    ]);
    await expect(readWorkspacePromptFiles()).resolves.toEqual([]);
  });

  it("loads user prompt files from the existing global command directory", async () => {
    const commandsDir = makeTempDir();
    writeFileSync(
      join(commandsDir, "review-diff.prompt.md"),
      "---\ndescription: Review changes.\nargument-hint: Add a focus area.\n---\nReview the changes.",
      "utf8",
    );
    writeFileSync(join(commandsDir, "legacy.md"), "Legacy command body.", "utf8");

    const commands = await readCommandsFromDir(commandsDir, "global");
    expect(commands).toMatchObject([
      {
        name: "review-diff",
        description: "Review changes.",
        argumentHint: "Add a focus area.",
        isPromptFile: true,
        scope: "global",
        template: "Review the changes.",
      },
      {
        name: "legacy",
        scope: "global",
        template: "Legacy command body.",
      },
    ]);
    expect(commands[1]?.isPromptFile).toBeUndefined();
  });
});
