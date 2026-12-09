/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { delimiter, dirname, join } from "node:path";
import { resolveWindowsSandboxLauncher } from "../../../deepseek/windowsSandbox";
import { getLspServerRegistry, MULTI_LANG_LSP_SPECS } from "../../../lsp/serverManager";
import { coreToolsForMode, DOMAIN_PACKS } from "../tools/router/catalog";
import { resolveCanonicalRootIdentity } from "./rootIdentity";

export interface RuntimeProbeInfo {
  available: boolean;
  executable: string | null;
  version: string | null;
}

export interface SearchCapabilitySnapshot {
  rootKey: string;
  platform: NodeJS.Platform;
  probedAt: number;
  runtimes: {
    node: RuntimeProbeInfo;
    python: RuntimeProbeInfo;
    powershell: RuntimeProbeInfo;
    git: RuntimeProbeInfo;
    ripgrep: RuntimeProbeInfo;
    typescript: RuntimeProbeInfo;
  };
  sandbox: {
    quickjsTier1Available: boolean;
    windowsSandboxAvailable: boolean;
    windowsLauncherPath: string | null;
    osEnforcementReady: boolean;
  };
  lsp: {
    activeServers: Array<{ languageId: string; cwd: string }>;
    supportedLanguages: string[];
  };
  toolCatalog: {
    canonicalOwner: "tools/router/toolSearch";
    domainPacks: string[];
    coreToolCountAgent: number;
    coreToolCountPlan: number;
    coreToolCountDebug: number;
    coreToolCountAsk: number;
  };
}

const CAPABILITY_TTL_MS = 30_000;

function findBinaryOnPath(names: readonly string[]): string | null {
  const pathEnv = process.env.PATH || process.env.Path || "";
  for (const segment of pathEnv.split(delimiter)) {
    const clean = segment.trim().replace(/^"|"$/g, "");
    if (!clean) continue;
    // Skip Microsoft Store execution alias stubs on Windows
    if (process.platform === "win32" && clean.toLowerCase().includes("windowsapps")) continue;
    for (const name of names) {
      const candidate = join(clean, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function runVersionProbe(executable: string | null, args: readonly string[], timeoutMs = 2000): string | null {
  if (!executable) return null;
  try {
    const res = spawnSync(executable, [...args], {
      encoding: "utf8",
      timeout: timeoutMs,
      windowsHide: true,
    });
    if (res.status !== 0) return null;
    const raw = `${res.stdout ?? ""}\n${res.stderr ?? ""}`.trim();
    if (!raw) return null;
    const firstLine = raw.split(/\r?\n/)[0]?.trim() ?? "";
    return firstLine || null;
  } catch {
    return null;
  }
}

function probeNodeRuntime(): RuntimeProbeInfo {
  const exe = process.execPath.toLowerCase().endsWith("node.exe") || process.execPath.toLowerCase().endsWith("/node")
    ? process.execPath
    : findBinaryOnPath(process.platform === "win32" ? ["node.exe"] : ["node"]);
  if (!exe) return { available: false, executable: null, version: null };
  const version = runVersionProbe(exe, ["--version"]);
  return { available: Boolean(version), executable: exe, version };
}

function probePythonRuntime(): RuntimeProbeInfo {
  const candidates = process.platform === "win32" ? ["python.exe", "python3.exe"] : ["python3", "python"];
  const exe = findBinaryOnPath(candidates);
  const version = runVersionProbe(exe, ["--version"]);
  return { available: Boolean(version), executable: version ? exe : null, version };
}

function probePowershellRuntime(): RuntimeProbeInfo {
  const candidates = process.platform === "win32" ? ["pwsh.exe", "powershell.exe"] : ["pwsh"];
  const exe = findBinaryOnPath(candidates);
  const version = runVersionProbe(exe, ["-NoProfile", "-Command", "$PSVersionTable.PSVersion.ToString()"]);
  return { available: Boolean(version), executable: version ? exe : null, version };
}

function probeGitRuntime(): RuntimeProbeInfo {
  const exe = findBinaryOnPath(process.platform === "win32" ? ["git.exe"] : ["git"]);
  const version = runVersionProbe(exe, ["--version"]);
  return { available: Boolean(version), executable: version ? exe : null, version };
}

function probeRipgrepRuntime(): RuntimeProbeInfo {
  try {
    const req = createRequire(import.meta.url);
    const mod = req("@vscode/ripgrep") as { rgPath?: string };
    const rgExe = mod?.rgPath && existsSync(mod.rgPath) ? mod.rgPath : null;
    const version = runVersionProbe(rgExe, ["--version"]);
    return { available: Boolean(version), executable: rgExe, version };
  } catch {
    const exe = findBinaryOnPath(process.platform === "win32" ? ["rg.exe"] : ["rg"]);
    const version = runVersionProbe(exe, ["--version"]);
    return { available: Boolean(version), executable: exe, version };
  }
}

function probeTypeScriptPackage(baseCwd: string): RuntimeProbeInfo {
  for (const anchor of [join(baseCwd, "package.json"), join(process.cwd(), "package.json")]) {
    try {
      const req = createRequire(anchor);
      const tsPkg = req("typescript/package.json") as { version?: string };
      if (tsPkg?.version) {
        return { available: true, executable: anchor, version: tsPkg.version };
      }
    } catch {
      // Try next anchor
    }
  }
  return { available: false, executable: null, version: null };
}

function checkQuickJsAvailable(): boolean {
  try {
    const resolved = (import.meta as { resolve?: (specifier: string) => string }).resolve?.("@earendil-works/pi-codemode");
    if (resolved) return true;
  } catch {
    // Fall through to workspace node_modules lookup (handles ESM-only package exports cleanly)
  }
  let cursor = process.cwd();
  for (let i = 0; i < 6; i += 1) {
    if (existsSync(join(cursor, "node_modules", "@earendil-works", "pi-codemode", "dist", "index.js"))) {
      return true;
    }
    const parent = dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  return false;
}

/**
 * Strictly probe & metadata-only capability registry.
 * Does NOT register, store, or execute tools (canonical ownership stays inside `tools/router/toolSearch.ts`).
 */
export class SearchCapabilityRegistry {
  private readonly cache = new Map<string, { at: number; snapshot: SearchCapabilitySnapshot }>();

  clearForTests(): void {
    this.cache.clear();
  }

  probe(rawRoot: string, options: { force?: boolean } = {}): SearchCapabilitySnapshot {
    const identity = resolveCanonicalRootIdentity(rawRoot);
    const now = Date.now();
    if (!options.force) {
      const cached = this.cache.get(identity.rootKey);
      if (cached && now - cached.at < CAPABILITY_TTL_MS) {
        return cached.snapshot;
      }
    }

    const winLauncher = process.platform === "win32" ? resolveWindowsSandboxLauncher() : null;
    const windowsSandboxAvailable = Boolean(winLauncher);
    const osEnforcementReady =
      process.platform === "win32"
        ? windowsSandboxAvailable
        : process.platform === "darwin"
          ? existsSync("/usr/bin/sandbox-exec")
          : Boolean(findBinaryOnPath(["bwrap"]));

    const snapshot: SearchCapabilitySnapshot = {
      rootKey: identity.rootKey,
      platform: process.platform,
      probedAt: now,
      runtimes: {
        node: probeNodeRuntime(),
        python: probePythonRuntime(),
        powershell: probePowershellRuntime(),
        git: probeGitRuntime(),
        ripgrep: probeRipgrepRuntime(),
        typescript: probeTypeScriptPackage(identity.canonicalRootPath),
      },
      sandbox: {
        quickjsTier1Available: checkQuickJsAvailable(),
        windowsSandboxAvailable,
        windowsLauncherPath: winLauncher,
        osEnforcementReady,
      },
      lsp: {
        activeServers: getLspServerRegistry().listActiveServers(),
        supportedLanguages: MULTI_LANG_LSP_SPECS.map((s) => s.languageId),
      },
      toolCatalog: {
        canonicalOwner: "tools/router/toolSearch",
        domainPacks: Object.keys(DOMAIN_PACKS),
        coreToolCountAgent: coreToolsForMode("agent").length,
        coreToolCountPlan: coreToolsForMode("plan").length,
        coreToolCountDebug: coreToolsForMode("debug").length,
        coreToolCountAsk: coreToolsForMode("ask").length,
      },
    };

    this.cache.set(identity.rootKey, { at: now, snapshot });
    return snapshot;
  }
}

let sharedRegistry: SearchCapabilityRegistry | null = null;

export function getCapabilityRegistry(): SearchCapabilityRegistry {
  if (!sharedRegistry) {
    sharedRegistry = new SearchCapabilityRegistry();
  }
  return sharedRegistry;
}

export function probeSearchCapabilities(rawRoot: string, options?: { force?: boolean }): SearchCapabilitySnapshot {
  return getCapabilityRegistry().probe(rawRoot, options);
}

export function resetCapabilityRegistryForTests(): void {
  sharedRegistry?.clearForTests();
  sharedRegistry = null;
}
