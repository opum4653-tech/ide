/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { extname } from "node:path";
import JSON5 from "json5";
import { parse as parseJsonc, printParseErrorCode, type ParseError } from "jsonc-parser";
import YAML from "yaml";
import { resolveActiveCwd, resolveToolPath } from "../fs/workspace/paths";
import { registerGuardedTool } from "../common/toolSafety";

function parseStructuredConfig(ext: string, text: string): unknown {
  if (ext === ".yaml" || ext === ".yml") return YAML.parse(text);
  if (ext === ".json5") return JSON5.parse(text);
  if (ext === ".jsonc") {
    const errors: ParseError[] = [];
    const parsed = parseJsonc(text, errors, { allowTrailingComma: true });
    if (errors.length > 0) {
      const first = errors[0]!;
      throw new Error(`Invalid JSONC (${printParseErrorCode(first.error)} at offset ${first.offset})`);
    }
    return parsed;
  }
  return JSON.parse(text);
}

function getByDotPath(obj: unknown, path: string): unknown {
  if (!path) return obj;
  let cur: unknown = obj;
  for (const part of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function setByDotPath(obj: Record<string, unknown>, path: string, value: unknown): void {
  const parts = path.split(".").filter(Boolean);
  if (parts.length === 0) throw new Error("Dot path cannot be empty.");
  let cur: Record<string, unknown> = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    const key = parts[i]!;
    if (!cur[key] || typeof cur[key] !== "object" || Array.isArray(cur[key])) {
      cur[key] = {};
    }
    cur = cur[key] as Record<string, unknown>;
  }
  cur[parts[parts.length - 1]!] = value;
}

function parseEnvKeys(text: string): string[] {
  const keys: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq > 0) keys.push(trimmed.slice(0, eq).replace(/^export\s+/, "").trim());
  }
  return keys;
}

export function registerConfigDataTools(ninsorAgent: ExtensionAPI, baseCwd: string): void {
  registerGuardedTool(ninsorAgent, {
    name: "cfgQuery",
    label: "Query structured config",
    description: "Read and query values from JSON, JSON5, JSONC, or YAML configuration files by dot-path.",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Config file path (.json, .json5, .jsonc, .yaml, .yml)" },
        keyPath: { type: "string", description: "Optional dot-separated path (e.g. 'compilerOptions.strict')" },
      },
      required: ["file"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const absPath = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.file);
      const raw = await readFile(absPath, "utf8");
      const parsed = parseStructuredConfig(extname(absPath).toLowerCase(), raw);
      const keyPath = typeof params.keyPath === "string" ? params.keyPath.trim() : "";
      const val = getByDotPath(parsed, keyPath);
      return {
        content: [{ type: "text", text: JSON.stringify(val === undefined ? null : val, null, 2) }],
        details: { ok: true, file: absPath, found: val !== undefined },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "cfgPatch",
    label: "Patch structured config",
    description: "Set or update a key path cleanly in JSON or YAML configuration files.",
    access: "write",
    parameters: {
      type: "object",
      properties: {
        file: { type: "string", description: "Target config file path (.json, .yaml, .yml)" },
        keyPath: { type: "string", description: "Dot-separated key path to set" },
        value: { description: "JSON value to set at keyPath" },
      },
      required: ["file", "keyPath"],
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const absPath = resolveToolPath(resolveActiveCwd(baseCwd, ctx), params.file);
      const ext = extname(absPath).toLowerCase();
      const raw = existsSync(absPath) ? await readFile(absPath, "utf8") : "{}";
      const parsed = parseStructuredConfig(ext, raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("Root config must be a mapping/object.");
      }
      setByDotPath(parsed as Record<string, unknown>, String(params.keyPath), params.value);
      const nextText =
        ext === ".yaml" || ext === ".yml" ? YAML.stringify(parsed) : `${JSON.stringify(parsed, null, 2)}\n`;
      await writeFile(absPath, nextText, "utf8");
      return {
        content: [{ type: "text", text: `Updated ${String(params.keyPath)} in ${absPath}` }],
        details: { ok: true, file: absPath, keyPath: params.keyPath },
      };
    },
  });

  registerGuardedTool(ninsorAgent, {
    name: "envCheck",
    label: "Validate .env schema",
    description: "Compare .env against .env.example (or requiredKeys) reporting missing/extra key names only (values never exposed).",
    access: "readonly",
    parameters: {
      type: "object",
      properties: {
        envPath: { type: "string", description: "Path to .env file (default '.env')" },
        examplePath: { type: "string", description: "Path to schema/template file (default '.env.example')" },
        requiredKeys: { type: "array", items: { type: "string" }, description: "Optional explicit list of required env var names" },
      },
    },
    execute: async (_id, params, _signal, _onUpdate, ctx) => {
      const activeCwd = resolveActiveCwd(baseCwd, ctx);
      const envFile = resolveToolPath(activeCwd, params.envPath ?? ".env");
      const exampleFile = resolveToolPath(activeCwd, params.examplePath ?? ".env.example");
      const actualKeys = new Set(existsSync(envFile) ? parseEnvKeys(await readFile(envFile, "utf8")) : []);
      const expectedKeys = new Set<string>(
        Array.isArray(params.requiredKeys) && params.requiredKeys.length > 0
          ? params.requiredKeys.map(String)
          : existsSync(exampleFile)
            ? parseEnvKeys(await readFile(exampleFile, "utf8"))
            : [],
      );
      const missing = [...expectedKeys].filter((k) => !actualKeys.has(k));
      const extra = [...actualKeys].filter((k) => !expectedKeys.has(k));
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ envExists: existsSync(envFile), expectedCount: expectedKeys.size, missing, extra }, null, 2),
          },
        ],
        details: { ok: missing.length === 0, missingCount: missing.length, missing, extra },
      };
    },
  });
}
