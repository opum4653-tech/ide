/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { promises as fs } from "node:fs";
import { basename, isAbsolute, join, resolve } from "node:path";
import { product } from "@app/product";

import { commandsDir } from "@app/storage";
import { wrapIpcHandler } from "./wrap";
import { optionalString, recordValue, requiredString } from "./validation";

export interface CustomSlashCommand {
  name: string;
  description: string;
  argumentHint?: string;
  isPromptFile?: boolean;
  template: string;
  scope: "project" | "global";
  filePath: string;
}

const VALID_COMMAND_NAME = /^[a-zA-Z0-9_-]{1,48}$/;

function parseCommandMarkdown(
  raw: string,
  fallbackName: string,
): { description: string; argumentHint?: string; template: string } {
  const normalized = raw.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return {
      description: `Custom workflow /${fallbackName}`,
      template: normalized.trim(),
    };
  }
  const endIdx = normalized.indexOf("\n---\n", 4);
  if (endIdx < 0) {
    return {
      description: `Custom workflow /${fallbackName}`,
      template: normalized.trim(),
    };
  }
  const frontmatter = normalized.slice(4, endIdx);
  const body = normalized.slice(endIdx + 5).trim();
  const descMatch = /^description:\s*(.+)$/m.exec(frontmatter);
  const argumentHintMatch = /^argument-hint:\s*(.+)$/m.exec(frontmatter);
  return {
    description: descMatch
      ? descMatch[1].trim().replace(/^['"]|['"]$/g, "")
      : `Custom workflow /${fallbackName}`,
    argumentHint: argumentHintMatch?.[1].trim().replace(/^['"]|['"]$/g, ""),
    template: body,
  };
}

export async function readCommandsFromDir(
  dir: string,
  scope: "project" | "global",
): Promise<CustomSlashCommand[]> {
  let files: string[];
  try {
    files = (await fs.readdir(dir)).filter((f) => f.endsWith(".md")).sort();
  } catch {
    return [];
  }
  files.sort((left, right) => {
    const leftPrompt = /\.prompt\.md$/iu.test(left);
    const rightPrompt = /\.prompt\.md$/iu.test(right);
    return Number(rightPrompt) - Number(leftPrompt) || left.localeCompare(right);
  });
  const out: CustomSlashCommand[] = [];
  for (const file of files) {
    const filePath = join(dir, file);
    const isPromptFile = /\.prompt\.md$/iu.test(file);
    const name = isPromptFile ? file.replace(/\.prompt\.md$/iu, "") : basename(file, ".md");
    if (!VALID_COMMAND_NAME.test(name)) continue;
    try {
      if (isPromptFile) {
        const fileStat = await fs.lstat(filePath);
        if (!fileStat.isFile() || fileStat.isSymbolicLink()) continue;
      }
      const content = await fs.readFile(filePath, "utf8");
      const parsed = parseCommandMarkdown(content, name);
      out.push({
        name,
        description: parsed.description,
        argumentHint: parsed.argumentHint,
        ...(isPromptFile ? { isPromptFile: true } : {}),
        template: parsed.template,
        scope,
        filePath,
      });
    } catch {
      continue;
    }
  }
  return out;
}

function isMissingPath(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    ((error as NodeJS.ErrnoException).code === "ENOENT" ||
      (error as NodeJS.ErrnoException).code === "ENOTDIR")
  );
}

export async function readWorkspacePromptFiles(cwd?: string): Promise<CustomSlashCommand[]> {
  if (!cwd || !isAbsolute(cwd)) return [];
  const workspace = resolve(cwd);
  const githubDir = join(workspace, ".github");
  const promptsDir = join(githubDir, "prompts");
  try {
    const githubStat = await fs.lstat(githubDir);
    if (!githubStat.isDirectory() || githubStat.isSymbolicLink()) return [];
    const promptsStat = await fs.lstat(promptsDir);
    if (!promptsStat.isDirectory() || promptsStat.isSymbolicLink()) return [];
  } catch (error) {
    if (isMissingPath(error)) return [];
    throw error;
  }

  const entries = await fs.readdir(promptsDir, { withFileTypes: true });
  entries.sort((left, right) => left.name.localeCompare(right.name));
  const commands: CustomSlashCommand[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !/\.prompt\.md$/iu.test(entry.name)) continue;
    const name = entry.name.replace(/\.prompt\.md$/iu, "");
    if (!VALID_COMMAND_NAME.test(name)) continue;
    const filePath = join(promptsDir, entry.name);
    const fileStat = await fs.lstat(filePath);
    if (!fileStat.isFile() || fileStat.isSymbolicLink()) continue;
    const parsed = parseCommandMarkdown(await fs.readFile(filePath, "utf8"), name);
    commands.push({
      name,
      description: parsed.description,
      argumentHint: parsed.argumentHint,
      isPromptFile: true,
      template: parsed.template,
      scope: "project",
      filePath,
    });
  }
  return commands;
}

function targetDir(scope: "project" | "global", cwd?: string): string {
  if (scope === "project") {
    if (!cwd || !isAbsolute(cwd)) {
      throw new Error("commands: valid project cwd is required for project commands");
    }
    return join(resolve(cwd), product.dataFolderName, "commands");
  }
  return commandsDir();
}

export function registerCustomCommandsIpc(): void {
  wrapIpcHandler("commands:list-custom", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "commands:list-custom payload");
    const rawCwd = typeof input.cwd === "string" ? input.cwd.trim() : "";
    const cwd = rawCwd ? requiredString(rawCwd, "cwd") : undefined;
    const globalList = await readCommandsFromDir(commandsDir(), "global");
    const projectList =
      cwd && isAbsolute(cwd)
        ? await readCommandsFromDir(
            join(resolve(cwd), product.dataFolderName, "commands"),
            "project",
          )
        : [];
    const workspacePromptFiles = await readWorkspacePromptFiles(cwd);
    // Workspace prompts override global commands; project commands win name conflicts.
    const merged = new Map<string, CustomSlashCommand>();
    for (const cmd of globalList) merged.set(cmd.name, cmd);
    for (const cmd of workspacePromptFiles) merged.set(cmd.name, cmd);
    for (const cmd of projectList) merged.set(cmd.name, cmd);
    return { commands: Array.from(merged.values()) };
  });

  wrapIpcHandler("commands:save-custom", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "commands:save-custom payload");
    const rawName = requiredString(input.name, "name").replace(/^\/+/, "").trim();
    if (!VALID_COMMAND_NAME.test(rawName)) {
      throw new Error("commands: name may only contain letters, numbers, dashes, and underscores");
    }
    const description =
      optionalString(input.description, "description") ?? `Custom workflow /${rawName}`;
    const template = requiredString(input.template, "template");
    const scope = input.scope === "project" ? "project" : "global";
    const cwd = optionalString(input.cwd, "cwd");

    const dir = targetDir(scope, cwd);
    await fs.mkdir(dir, { recursive: true });
    const filePath = join(dir, `${rawName}.md`);
    const safeDesc = description.replace(/[\r\n]+/g, " ").trim();
    const content = `---\ndescription: ${safeDesc}\n---\n\n${template.trim()}\n`;
    await fs.writeFile(filePath, content, "utf8");
    return {
      command: {
        name: rawName,
        description: safeDesc,
        template: template.trim(),
        scope,
        filePath,
      } satisfies CustomSlashCommand,
    };
  });

  wrapIpcHandler("commands:delete-custom", async (_e, args: unknown) => {
    const input = recordValue(args ?? {}, "commands:delete-custom payload");
    const rawName = requiredString(input.name, "name").replace(/^\/+/, "").trim();
    if (!VALID_COMMAND_NAME.test(rawName)) {
      throw new Error("commands: invalid command name");
    }
    const scope = input.scope === "project" ? "project" : "global";
    const cwd = optionalString(input.cwd, "cwd");
    const dir = targetDir(scope, cwd);
    await fs.unlink(join(dir, `${rawName}.md`)).catch(() => undefined);
    return { ok: true };
  });
}
