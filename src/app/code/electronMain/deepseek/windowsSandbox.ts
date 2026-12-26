/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { agentHome, sandboxDir } from "@app/storage";

let cachedLauncherPath: string | null | undefined;

export interface WindowsSandboxResourceLimits {
  maxProcesses?: number;
  maxMemoryMb?: number;
  maxJobMemoryMb?: number;
  cpuTimeMs?: number;
  timeoutMs?: number;
}

function candidateRustLauncherPaths(): string[] {
  const candidates: string[] = [];
  const resourcesPath = (process as { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    candidates.push(join(resourcesPath, "windowsSandbox", "sandbox.exe"));
  }
  const cwd = process.cwd();
  candidates.push(
    join(cwd, "resources", "windowsSandbox", "sandbox.exe"),
    join(cwd, "native", "target", "x86_64-pc-windows-msvc", "release", "sandbox.exe"),
    join(cwd, "native", "target", "x86_64-pc-windows-gnu", "release", "sandbox.exe"),
    join(cwd, "native", "target", "release", "sandbox.exe"),
    resolve(__dirname, "..", "..", "resources", "windowsSandbox", "sandbox.exe"),
    resolve(__dirname, "..", "..", "..", "resources", "windowsSandbox", "sandbox.exe"),
    resolve(__dirname, "..", "..", "..", "..", "resources", "windowsSandbox", "sandbox.exe"),
  );
  return candidates;
}

function candidateLauncherPaths(): string[] {
  const candidates: string[] = [];
  const resourcesPath = (process as { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    candidates.push(join(resourcesPath, "windowsSandbox", "winSandbox.exe"));
  }
  candidates.push(
    join(agentHome(), "bin", "winSandbox.exe"),
    join(process.cwd(), "resources", "windowsSandbox", "winSandbox.exe"),
    resolve(__dirname, "resources", "windowsSandbox", "winSandbox.exe"),
    resolve(__dirname, "..", "resources", "windowsSandbox", "winSandbox.exe"),
    resolve(__dirname, "..", "..", "resources", "windowsSandbox", "winSandbox.exe"),
    resolve(__dirname, "..", "..", "..", "resources", "windowsSandbox", "winSandbox.exe"),
  );
  return candidates;
}

function findSandboxSourceCs(): string | null {
  const candidates = [
    join(process.cwd(), "resources", "windowsSandbox", "windowsSandbox.cs"),
    resolve(__dirname, "..", "..", "resources", "windowsSandbox", "windowsSandbox.cs"),
    resolve(__dirname, "..", "..", "..", "resources", "windowsSandbox", "windowsSandbox.cs"),
    resolve(__dirname, "..", "..", "..", "..", "resources", "windowsSandbox", "windowsSandbox.cs"),
  ];
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

function findDotNetCompiler(): string | null {
  const winDir = process.env.WINDIR || process.env.SystemRoot || "C:\\Windows";
  const archCandidates = process.arch === "ia32"
    ? [join(winDir, "Microsoft.NET", "Framework", "v4.0.30319", "csc.exe")]
    : [
        join(winDir, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe"),
        join(winDir, "Microsoft.NET", "Framework", "v4.0.30319", "csc.exe"),
      ];
  for (const p of archCandidates) {
    if (existsSync(p)) return p;
  }
  return null;
}

export function resolveWindowsSandboxLauncher(): string | null {
  if (process.platform !== "win32") return null;
  if (cachedLauncherPath !== undefined) return cachedLauncherPath;

  for (const rustExe of candidateRustLauncherPaths()) {
    if (existsSync(rustExe)) {
      cachedLauncherPath = rustExe;
      return rustExe;
    }
  }

  const csPath = findSandboxSourceCs();
  const csMtime = csPath ? statSync(csPath).mtimeMs : 0;

  let freshestCandidate: string | null = null;
  let needsRecompile = false;
  for (const candidate of candidateLauncherPaths()) {
    if (!existsSync(candidate)) continue;
    const exeMtime = statSync(candidate).mtimeMs;
    if (csPath && exeMtime + 1 < csMtime) {
      needsRecompile = true;
      continue;
    }
    freshestCandidate = candidate;
    break;
  }

  if (freshestCandidate && !needsRecompile) {
    cachedLauncherPath = freshestCandidate;
    return freshestCandidate;
  }

  const csc = findDotNetCompiler();
  if (csPath && csc) {
    const outExe = join(agentHome(), "bin", "winSandbox.exe");
    try {
      mkdirSync(dirname(outExe), { recursive: true });
      const platformFlag = process.arch === "ia32" ? "/platform:x86" : "/platform:x64";
      const compiled = spawnSync(csc, ["/nologo", "/optimize+", platformFlag, `/out:${outExe}`, csPath], {
        encoding: "utf8",
        windowsHide: true,
      });
      if (compiled.status === 0 && existsSync(outExe)) {
        cachedLauncherPath = outExe;
        return outExe;
      }
    } catch {
      // Fall through cleanly
    }
  }

  for (const candidate of candidateLauncherPaths()) {
    if (existsSync(candidate)) {
      cachedLauncherPath = candidate;
      return candidate;
    }
  }

  cachedLauncherPath = null;
  return null;
}

export function resetWindowsSandboxCacheForTest(): void {
  cachedLauncherPath = undefined;
}

export function ensureWindowsSandboxTempDir(): string {
  const dir = sandboxDir("tmp");
  mkdirSync(dir, { recursive: true });
  return dir;
}

function findExecutableOnPath(names: readonly string[]): string | null {
  const pathEnv = process.env.PATH || process.env.Path || "";
  for (const segment of pathEnv.split(delimiter)) {
    const trimmed = segment.trim().replace(/^"|"$/g, "");
    if (!trimmed) continue;
    // Skip Microsoft Store execution alias stubs that return exit code 9009 inside sandboxes
    if (trimmed.toLowerCase().includes("windowsapps")) continue;
    for (const name of names) {
      const candidate = join(trimmed, name);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

function findHostNodeExecutable(): string | null {
  if (basename(process.execPath).toLowerCase() === "node.exe" && existsSync(process.execPath)) {
    return process.execPath;
  }
  return findExecutableOnPath(["node.exe"]);
}

function copyFileIfChanged(srcPath: string, destPath: string): void {
  if (!existsSync(srcPath)) return;
  const srcStat = statSync(srcPath);
  if (!srcStat.isFile()) return;
  if (existsSync(destPath) && statSync(destPath).size === srcStat.size) return;
  mkdirSync(dirname(destPath), { recursive: true });
  const tmpFile = `${destPath}.${process.pid}.${Date.now()}.tmp`;
  try {
    copyFileSync(srcPath, tmpFile);
    renameSync(tmpFile, destPath);
  } catch {
    try {
      if (existsSync(tmpFile)) rmSync(tmpFile, { force: true });
    } catch {
      // Ignore temp cleanup failures
    }
  }
}

export function ensureWindowsSandboxRuntimeDir(): string | null {
  if (process.platform !== "win32") return null;
  const hostNode = findHostNodeExecutable();
  if (!hostNode) return null;
  try {
    const runtimeDir = sandboxDir("runtime", process.version);
    mkdirSync(runtimeDir, { recursive: true });
    const targetNode = join(runtimeDir, "node.exe");
    copyFileIfChanged(hostNode, targetNode);
    return existsSync(targetNode) ? runtimeDir : null;
  } catch {
    return null;
  }
}

function isPythonCommand(cmd: string): boolean {
  const base = basename(cmd).toLowerCase();
  return base === "python" || base === "python3" || /^python3?(?:\.\d+)?\.exe$/.test(base);
}

function resolveHostPythonExecutable(requested: string): string | null {
  if (existsSync(requested) && !requested.toLowerCase().includes("windowsapps")) {
    return resolve(requested);
  }
  return findExecutableOnPath(["python.exe", "python3.exe"]);
}

const PY_LIB_SKIP_DIRS = new Set([
  "__pycache__",
  "test",
  "tests",
  "idlelib",
  "tkinter",
  "turtledemo",
  "ensurepip",
  "venv",
  "site-packages",
  "pydoc_data",
]);

function copyDirectoryTreeFiltered(srcDir: string, dstDir: string): void {
  if (!existsSync(srcDir)) return;
  mkdirSync(dstDir, { recursive: true });
  for (const entry of readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = join(srcDir, entry.name);
    const dstPath = join(dstDir, entry.name);
    if (entry.isDirectory()) {
      if (PY_LIB_SKIP_DIRS.has(entry.name)) continue;
      copyDirectoryTreeFiltered(srcPath, dstPath);
    } else if (entry.isFile() && /\.(?:py|pyd|dll)$/i.test(entry.name)) {
      copyFileIfChanged(srcPath, dstPath);
    }
  }
}

export function ensureWindowsSandboxPythonRuntimeDir(requestedCmd = "python.exe"): string | null {
  if (process.platform !== "win32") return null;
  const hostPy = resolveHostPythonExecutable(requestedCmd);
  if (!hostPy) return null;
  try {
    const pyRoot = dirname(hostPy);
    const runtimeDir = sandboxDir("runtime", "python");
    mkdirSync(runtimeDir, { recursive: true });

    // Mirror top-level python.exe and C runtime / Python DLLs so AppContainer can load them cleanly
    for (const entry of readdirSync(pyRoot, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      if (/^(?:python.*\.exe|python.*\.dll|vcruntime.*\.dll)$/i.test(entry.name)) {
        copyFileIfChanged(join(pyRoot, entry.name), join(runtimeDir, entry.name));
      }
    }

    // Mirror DLLs/*.pyd and *.dll (_socket.pyd, _ssl.pyd, etc.)
    copyDirectoryTreeFiltered(join(pyRoot, "DLLs"), join(runtimeDir, "DLLs"));

    // Mirror core Python stdlib packages (including directory packages like re/, json/, encodings/)
    copyDirectoryTreeFiltered(join(pyRoot, "Lib"), join(runtimeDir, "Lib"));

    const stagedExe = join(runtimeDir, "python.exe");
    return existsSync(stagedExe) ? runtimeDir : null;
  } catch {
    return null;
  }
}

export function cleanupWindowsSandboxAcl(dirPath: string): void {
  if (process.platform !== "win32" || !dirPath) return;
  const launcher = resolveWindowsSandboxLauncher();
  if (!launcher) return;
  try {
    spawnSync(launcher, ["--cleanup-logon-acl", dirPath], {
      stdio: "ignore",
      windowsHide: true,
    });
  } catch {
    // Best-effort cleanup after forced child termination.
  }
}

export function buildWindowsSandboxArgv(
  argv: readonly string[],
  options: {
    mode: "read-only" | "workspace-write";
    workspaceRoot: string;
    network?: "off" | "inherit";
    limits?: WindowsSandboxResourceLimits;
  },
): { argv: string[]; envPatch: Record<string, string> } | null {
  const launcher = resolveWindowsSandboxLauncher();
  if (!launcher || argv.length === 0) return null;
  const sandboxTemp = ensureWindowsSandboxTempDir();
  const runtimeDir = ensureWindowsSandboxRuntimeDir();
  const network = options.network ?? "off";
  const allowReadArgs: string[] = [];
  if (runtimeDir) allowReadArgs.push("--allow-read", runtimeDir);

  let effectiveArgv = [...argv];
  const pyEnvPatch: Record<string, string> = {};
  const cmd0 = argv[0];
  if (cmd0 && isPythonCommand(cmd0)) {
    const pyRuntimeDir = ensureWindowsSandboxPythonRuntimeDir(cmd0);
    if (pyRuntimeDir) {
      effectiveArgv[0] = join(pyRuntimeDir, "python.exe");
      allowReadArgs.push("--allow-read", pyRuntimeDir);
      pyEnvPatch.PYTHONHOME = pyRuntimeDir;
      pyEnvPatch.PYTHONNOUSERSITE = "1";
    }
  }

  const limitArgs: string[] = [];
  if (options.limits?.maxProcesses && options.limits.maxProcesses > 0) {
    limitArgs.push("--max-processes", String(Math.floor(options.limits.maxProcesses)));
  }
  if (options.limits?.maxMemoryMb && options.limits.maxMemoryMb > 0) {
    limitArgs.push("--max-memory-mb", String(Math.floor(options.limits.maxMemoryMb)));
  }
  if (options.limits?.maxJobMemoryMb && options.limits.maxJobMemoryMb > 0) {
    limitArgs.push("--max-job-memory-mb", String(Math.floor(options.limits.maxJobMemoryMb)));
  }
  if (options.limits?.cpuTimeMs && options.limits.cpuTimeMs > 0) {
    limitArgs.push("--cpu-time-ms", String(Math.floor(options.limits.cpuTimeMs)));
  }
  if (options.limits?.timeoutMs && options.limits.timeoutMs > 0) {
    limitArgs.push("--timeout-ms", String(Math.floor(options.limits.timeoutMs)));
  }

  const basePath = process.env.PATH || process.env.Path || "";
  const patchedPath = runtimeDir ? `${runtimeDir}${basePath ? `${delimiter}${basePath}` : ""}` : basePath;
  return {
    argv: [
      launcher,
      "--mode",
      options.mode,
      "--network",
      network,
      "--workspace",
      options.workspaceRoot,
      "--allow-write",
      sandboxTemp,
      ...allowReadArgs,
      ...limitArgs,
      "--",
      ...effectiveArgv,
    ],
    envPatch: {
      TMP: sandboxTemp,
      TEMP: sandboxTemp,
      ...pyEnvPatch,
      ...(patchedPath ? { PATH: patchedPath } : {}),
    },
  };
}
