#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const AGENT_ROOT_SRC_DIR = join(ROOT, "src", "app", "platform", "agent");
const AGENT_PKG_DIR = join(AGENT_ROOT_SRC_DIR, "common", "agent");
const BOOTSTRAP_DIR = join(ROOT, "src", "app", "code", "electronMain", "bootstrap");

const FORBIDDEN_FULL_EXTENSION_PATTERNS: readonly { label: string; regex: RegExp }[] = [
  { label: "electron import", regex: /from\s+["']electron["']|require\(["']electron["']\)/ },
  { label: "react import", regex: /from\s+["']react(?:-dom)?["']/ },
  { label: "@app/workbench import", regex: /from\s+["']@app\/workbench|src\/app\/workbench/ },
  { label: "UI package import", regex: /from\s+["']@app\/(?:account|auditCenter|billing|collaboration|contract|conversation|dialogs|experts|files|filesTree|home|layout|library|locale|markdown|mcp|memory|modules|onboarding|primitives|runtime|settings|settingsModels|shared|shell|sidebar|slots|state|theme|workbench)(?:\/|["'])/ },
  { label: "casdoor module import", regex: /(?:from|import\()\s*["'][^"']*(?:electronMain\/(?:casdoor|authentication)|@app\/authCasdoor)/ },
  { label: "electronMain reverse import", regex: /(?:from|import\(|require\()\s*["'][^"']*electronMain\// },
];

const FORBIDDEN_AGENT_CORE_PATTERNS: readonly { label: string; regex: RegExp }[] = [
  { label: "electron import", regex: /from\s+["']electron["']|require\(["']electron["']\)/ },
  { label: "react import", regex: /from\s+["']react(?:-dom)?["']/ },
  { label: "@app/product import", regex: /from\s+["']@app\/product["']/ },
  { label: "@app/workbench import", regex: /from\s+["']@app\/workbench|src\/app\/workbench/ },
  { label: "UI package import", regex: /from\s+["']@app\/(?:account|auditCenter|billing|collaboration|contract|conversation|dialogs|experts|files|filesTree|home|layout|library|locale|markdown|mcp|memory|modules|onboarding|primitives|runtime|settings|settingsModels|shared|shell|sidebar|slots|state|theme|workbench)(?:\/|["'])/ },
  { label: "casdoor import", regex: /casdoor/i },
  { label: "UI rules hardcoded reference", regex: /docs\/uiRules\.md/ },
  { label: "browserAgent hardcoded reference", regex: /\bbrowserAgent\b/ },
  { label: "forced workspace dotfolder (.app/ or .ninide)", regex: /['"]\.app(?:\/|['"])|\bjoin\([^)]*['"]\.app['"]|\.ninide/ },
];

const STRICT_NAME_PATHS: readonly string[] = [
  join(ROOT, "src", "app", "platform", "agent", "common", "agent"),
  join(ROOT, "src", "app", "platform", "agent", "node", "agent"),
  join(ROOT, "src", "app", "platform", "agent", "common", "agentSlot.ts"),
  join(ROOT, "src", "app", "platform", "agent", "common", "runtimeConfig.ts"),
  join(ROOT, "src", "app", "code", "electronMain", "agent"),
  join(ROOT, "src", "app", "code", "electronMain", "bootstrap", "recoverableError.ts"),
  join(ROOT, "src", "app", "code", "electronMain", "ipc", "agentSlot.ts"),
  join(ROOT, "src", "app", "code", "electronMain", "agent", "nativeSlotProvider.ts"),
  join(ROOT, "src", "app", "platform", "agent", "node", "brain", "observability", "turnTelemetry.ts"),
  join(ROOT, "src", "app", "platform", "agent", "common", "routerIntent.ts"),
  join(ROOT, "src", "app", "workbench", "contrib", "chat", "contract", "src", "controller", "agentSlotClient.ts"),
  join(ROOT, "scripts", "checkAgentBoundary.ts"),
];

const ALLOWED_SPECIAL_NAMES = new Set(["package.json", "tsconfig.json"]);

function stripKnownExtension(name: string): string {
  for (const ext of [".test.tsx", ".test.ts", ".d.ts", ".module.css", ".tsx", ".ts"]) {
    if (name.endsWith(ext)) return name.slice(0, -ext.length);
  }
  return name;
}

function validateStrictName(fullPath: string, isDir: boolean, errors: string[]): void {
  const name = basename(fullPath);
  if (!isDir && ALLOWED_SPECIAL_NAMES.has(name)) return;
  const stem = isDir ? name : stripKnownExtension(name);
  if (/[-_0-9.]/.test(stem)) {
    errors.push(`Forbidden character (-, _, digit, or extra dot) in name: ${relative(ROOT, fullPath)}`);
  }
  if (/ninide|ninsor/i.test(stem)) {
    errors.push(`Brand name leaked into filename/foldername: ${relative(ROOT, fullPath)}`);
  }
}

function walkFiles(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
}

function walkNames(targetPath: string, errors: string[]): void {
  const st = statSync(targetPath);
  if (st.isFile()) {
    validateStrictName(targetPath, false, errors);
    return;
  }
  if (st.isDirectory()) {
    validateStrictName(targetPath, true, errors);
    for (const entry of readdirSync(targetPath, { withFileTypes: true })) {
      if (entry.name === "node_modules" || entry.name === "dist") continue;
      walkNames(join(targetPath, entry.name), errors);
    }
  }
}

const errors: string[] = [];

const agentRootFiles: string[] = [];
walkFiles(AGENT_ROOT_SRC_DIR, agentRootFiles);
for (const file of agentRootFiles) {
  if (!file.endsWith(".ts") && !file.endsWith(".tsx")) continue;
  const rel = relative(ROOT, file);
  const isTest = file.endsWith(".test.ts") || file.endsWith(".test.tsx");
  if (isTest) continue;
  const content = readFileSync(file, "utf8");
  for (const rule of FORBIDDEN_FULL_EXTENSION_PATTERNS) {
    if (rule.regex.test(content)) {
      errors.push(`Agent extension boundary violation (${rule.label}) in ${rel}`);
    }
  }
}

// 1. Check packages/agent core cleanliness (skip tests where external mocks are tested intentionally).
const agentFiles: string[] = [];
walkFiles(AGENT_PKG_DIR, agentFiles);
for (const file of agentFiles) {
  if (!file.endsWith(".ts") && !file.endsWith(".tsx")) continue;
  const rel = relative(ROOT, file);
  const isTest = file.endsWith(".test.ts") || file.endsWith(".test.tsx");
  if (isTest) continue;
  const content = readFileSync(file, "utf8");
  for (const rule of FORBIDDEN_AGENT_CORE_PATTERNS) {
    if (rule.regex.test(content)) {
      errors.push(`Portable agent boundary violation (${rule.label}) in ${rel}`);
    }
  }
}

// 2. Ensure electronMain/bootstrap never statically imports host/agent internals.
const bootstrapFiles: string[] = [];
walkFiles(BOOTSTRAP_DIR, bootstrapFiles);
for (const file of bootstrapFiles) {
  if (!file.endsWith(".ts") && !file.endsWith(".tsx")) continue;
  const content = readFileSync(file, "utf8");
  if (/from\s+["'][^"']*host\/agent\//.test(content)) {
    errors.push(`Main software bootstrap leakage into host/agent: ${relative(ROOT, file)}`);
  }
}

// 3. Enforce strict plain naming rule (zero -, _, 0-9, or brand names) on new/refactored artifacts.
for (const p of STRICT_NAME_PATHS) {
  walkNames(p, errors);
}

if (errors.length > 0) {
  console.error("[check-agent-boundary] FAILED:\n" + errors.map((e) => `  - ${e}`).join("\n"));
  process.exit(1);
}

console.log(`[check-agent-boundary] PASS: verified ${agentFiles.length} @app/agent files, bootstrap isolation, and strict plain naming.`);
