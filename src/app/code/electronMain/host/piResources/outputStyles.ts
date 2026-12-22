/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import matter from "gray-matter";
import { access, lstat, readFile, readdir } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { BUILTIN_OUTPUT_STYLES, builtinOutputStyle } from "./builtinOutputStyles";
import { agentRoot, readJson, writeJson } from "./shared";
import { managedRootDir, resolveScopedSettings } from "./managed";

export type OutputStyleSource = "builtin" | "user" | "project" | "managed";

export interface OutputStyleInfo {
  name: string;
  description?: string;
  instructions: string;
  keepCodingInstructions: boolean;
  source: OutputStyleSource;
  path?: string;
}

const MAX_STYLE_BYTES = 64 * 1024;

async function pathExists(target: string): Promise<boolean> {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

async function workspaceRootOf(cwd: string): Promise<string> {
  let cursor = resolve(cwd);
  while (true) {
    if (await pathExists(join(cursor, ".git"))) return cursor;
    const parent = dirname(cursor);
    if (parent === cursor) return resolve(cwd);
    cursor = parent;
  }
}

async function parseStyleFile(file: string, source: OutputStyleSource): Promise<OutputStyleInfo | undefined> {
  try {
    const fileStat = await lstat(file);
    if (!fileStat.isFile() || fileStat.isSymbolicLink() || fileStat.size > MAX_STYLE_BYTES) return undefined;
    const raw = await readFile(file, "utf8");
    let data: Record<string, unknown> = {};
    let body = raw;
    try {
      const parsed = matter(raw);
      data = (parsed.data ?? {}) as Record<string, unknown>;
      body = parsed.content;
    } catch {
      // Invalid frontmatter: load the whole file as instructions under its file name.
      body = raw;
    }
    const declared = typeof data.name === "string" && data.name.trim() ? data.name.trim() : basename(file, ".md");
    if (!declared || /[\r\n]/.test(declared)) return undefined;
    const description = typeof data.description === "string" && data.description.trim() ? data.description.trim() : undefined;
    return {
      name: declared,
      ...(description ? { description } : {}),
      instructions: body.trim(),
      keepCodingInstructions: data["keep-coding-instructions"] === true,
      source,
      path: file,
    };
  } catch {
    return undefined;
  }
}

async function readStylesFromDir(dir: string, source: OutputStyleSource): Promise<OutputStyleInfo[]> {
  let entries: import("node:fs").Dirent[] = [];
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const result: OutputStyleInfo[] = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".md")) continue;
    const style = await parseStyleFile(join(dir, entry.name), source);
    if (style) result.push(style);
  }
  return result;
}

export async function listOutputStyles(cwd?: string | null): Promise<OutputStyleInfo[]> {
  const byName = new Map<string, OutputStyleInfo>();
  const key = (name: string) => name.trim().toLowerCase();
  for (const builtin of BUILTIN_OUTPUT_STYLES) {
    byName.set(key(builtin.name), {
      name: builtin.name,
      description: builtin.description,
      instructions: builtin.instructions,
      keepCodingInstructions: builtin.keepCodingInstructions,
      source: "builtin",
    });
  }
  for (const style of await readStylesFromDir(join(agentRoot(), "output-styles"), "user")) {
    byName.set(key(style.name), style);
  }
  if (cwd && cwd.trim()) {
    const root = await workspaceRootOf(cwd);
    const directories: string[] = [];
    let cursor = resolve(cwd);
    while (true) {
      directories.push(cursor);
      if (cursor === root) break;
      const parent = dirname(cursor);
      if (parent === cursor) break;
      cursor = parent;
    }
    // Farthest folder first so the folder closest to cwd wins on a name conflict.
    for (const directory of directories.reverse()) {
      for (const style of await readStylesFromDir(join(directory, ".claude", "output-styles"), "project")) {
        byName.set(key(style.name), style);
      }
    }
  }
  // Managed styles are read-only and sit at the top of the precedence order.
  for (const style of await readStylesFromDir(join(managedRootDir(), "output-styles"), "managed")) {
    byName.set(key(style.name), style);
  }
  return [...byName.values()].sort((left, right) => left.name.localeCompare(right.name));
}

export async function findOutputStyle(name: string, cwd?: string | null): Promise<OutputStyleInfo | undefined> {
  const wanted = name.trim().toLowerCase();
  return (await listOutputStyles(cwd)).find((style) => style.name.toLowerCase() === wanted);
}

export async function resolveActiveOutputStyle(cwd?: string | null): Promise<OutputStyleInfo> {
  const settings = await resolveScopedSettings(cwd, join(agentRoot(), "settings.json"));
  const selected = typeof settings.outputStyle === "string" && settings.outputStyle.trim() ? settings.outputStyle.trim() : undefined;
  const styles = await listOutputStyles(cwd);
  const found = selected
    ? styles.find((style) => style.name.toLowerCase() === selected!.toLowerCase())
    : undefined;
  return found ?? styles.find((style) => style.name.toLowerCase() === "default") ?? styles[0];
}

export async function setOutputStyle(name: string, cwd?: string | null): Promise<OutputStyleInfo> {
  const style = await findOutputStyle(name, cwd);
  if (!style) throw new Error(`Output style not found: ${name}`);
  const file = join(agentRoot(), "settings.json");
  const settings = await readJson<Record<string, unknown>>(file, {});
  settings.outputStyle = style.name;
  await writeJson(file, settings);
  return style;
}

export function renderOutputStyleSection(style: OutputStyleInfo): string {
  if (!style.instructions.trim()) return "";
  const lines = [`<outputStyle name="${style.name}">`];
  if (!style.keepCodingInstructions) {
    lines.push("This output style replaces the default software-engineering workflow guidance. Follow this style instead.");
  } else {
    lines.push("Keep the default software-engineering workflow guidance alongside this style.");
  }
  lines.push(style.instructions.trim(), "</outputStyle>");
  return lines.join("\n");
}

export { builtinOutputStyle };
