/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = resolve(process.cwd());
const scriptPath = resolve(fileURLToPath(import.meta.url));
const noBuild = process.argv.includes("--no-build");
const stopRequested = process.argv.includes("--stop");
const fresh = process.argv.includes("--fresh");
const statePath = join(
  tmpdir(),
  `app-dev-${createHash("sha256").update(root.toLowerCase()).digest("hex").slice(0, 16)}.json`,
);

function readState() {
  if (!existsSync(statePath)) return null;
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  if (
    !state
    || typeof state !== "object"
    || typeof state.root !== "string"
    || state.root.toLowerCase() !== root.toLowerCase()
    || !Number.isSafeInteger(state.pid)
    || state.pid < 1
    || (state.electronPid !== null && (!Number.isSafeInteger(state.electronPid) || state.electronPid < 1))
    || (state.electronPath !== null && (typeof state.electronPath !== "string" || state.electronPath.length === 0))
    || ((state.electronPid === null) !== (state.electronPath === null))
  ) {
    throw new Error(`Invalid App dev process state: ${statePath}`);
  }
  return state;
}

function writeState(electronPid, electronPath) {
  writeFileSync(
    statePath,
    JSON.stringify({ root, pid: process.pid, electronPid, electronPath }),
    "utf8",
  );
}

function removeState() {
  const state = readState();
  if (state?.pid === process.pid && existsSync(statePath)) unlinkSync(statePath);
}

function normalizedWindowsPath(value) {
  return resolve(value).replaceAll("/", "\\").toLowerCase();
}

function queryWindowsProcess(pid) {
  const output = execFileSync(
    "powershell.exe",
    [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `$p = Get-CimInstance Win32_Process -Filter 'ProcessId = ${pid}'; if ($p) { $p | Select-Object ProcessId, CommandLine, ExecutablePath | ConvertTo-Json -Compress }`,
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
  return output ? JSON.parse(output) : null;
}

function isLauncherProcess(info) {
  if (!info?.CommandLine || info.ProcessId === process.pid) return false;
  const commandLine = info.CommandLine.replaceAll("/", "\\").toLowerCase();
  return commandLine.includes(normalizedWindowsPath(scriptPath))
    && commandLine.includes(normalizedWindowsPath(root))
    && !commandLine.includes("--stop");
}

function stopProcessTree(pid) {
  execFileSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { stdio: "inherit" });
}

function killAllWorkspaceAppProcesses() {
  const escapedRoot = normalizedWindowsPath(root).replace(/'/g, "''");
  const psScript = [
    `$root = '${escapedRoot}';`,
    `$selfPid = ${process.pid};`,
    `$procs = Get-CimInstance Win32_Process | Where-Object {`,
    `  $_.ProcessId -ne $selfPid -and`,
    `  ($_.Name -match '^(electron|node)\\.exe$') -and`,
    `  (($_.CommandLine -and $_.CommandLine.Replace('/', '\\').ToLower().Contains($root)) -or`,
    `   ($_.ExecutablePath -and $_.ExecutablePath.Replace('/', '\\').ToLower().Contains($root)))`,
    `};`,
    `$procs | Select-Object -ExpandProperty ProcessId`,
  ].join(" ");
  let output = "";
  try {
    output = execFileSync(
      "powershell.exe",
      ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", psScript],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    ).trim();
  } catch {
    return 0;
  }
  const pids = output
    .split(/\r?\n/)
    .map((line) => Number(line.trim()))
    .filter((pid) => Number.isSafeInteger(pid) && pid > 0 && pid !== process.pid);
  let killed = 0;
  for (const pid of pids) {
    try {
      execFileSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
      killed += 1;
    } catch {
      // process may already have exited as part of a parent tree kill
    }
  }
  return killed;
}

function stopExistingInstance() {
  if (process.platform !== "win32") {
    throw new Error("The --stop option is currently supported on Windows only.");
  }
  const state = readState();
  if (state) {
    const launcher = queryWindowsProcess(state.pid);
    if (isLauncherProcess(launcher)) {
      try { stopProcessTree(state.pid); } catch { /* ignore */ }
    } else if (state.electronPid && state.electronPath) {
      const electron = queryWindowsProcess(state.electronPid);
      const expectedExecutable = normalizedWindowsPath(state.electronPath);
      const actualExecutable = electron?.ExecutablePath
        ? normalizedWindowsPath(electron.ExecutablePath)
        : "";
      if (actualExecutable === expectedExecutable && typeof electron?.CommandLine === "string") {
        const commandLine = electron.CommandLine.replaceAll("/", "\\").toLowerCase();
        if (commandLine.includes(normalizedWindowsPath(root))) {
          try { stopProcessTree(state.electronPid); } catch { /* ignore */ }
        }
      }
    }
    if (existsSync(statePath)) unlinkSync(statePath);
  }

  const swept = killAllWorkspaceAppProcesses();
  console.log(
    swept > 0 || state
      ? `Stopped all App processes and localhost/host services (terminated ${swept} additional process(es)).`
      : "No running App processes were found."
  );
}

function assertNoExistingInstance() {
  const state = readState();
  if (!state) return;
  if (process.platform !== "win32") return;
  if (isLauncherProcess(queryWindowsProcess(state.pid))) {
    throw new Error("App is already running. Choose Exit in dev.bat before starting another instance.");
  }
  if (state.electronPid && state.electronPath) {
    const electron = queryWindowsProcess(state.electronPid);
    if (electron?.ExecutablePath
      && normalizedWindowsPath(electron.ExecutablePath) === normalizedWindowsPath(state.electronPath)
      && electron.CommandLine?.replaceAll("/", "\\").toLowerCase().includes(normalizedWindowsPath(root))) {
      throw new Error("App is already running. Choose Exit in dev.bat before starting another instance.");
    }
  }
  if (existsSync(statePath)) unlinkSync(statePath);
}

function candidates() {
  const values = [
    process.env.APP_ELECTRON_EXEC_PATH,
    process.env.ELECTRON_EXEC_PATH,
    join(root, "node_modules/electron/dist/Electron.app/Contents/MacOS/Electron"),
    join(root, "node_modules/electron/dist/electron"),
    join(root, "node_modules/electron/dist/electron.exe"),
    "/Applications/Electron.app/Contents/MacOS/Electron",
  ];
  if (process.platform === "darwin") {
    try {
      const discoveredApps = execFileSync(
        "mdfind",
        ["kMDItemCFBundleIdentifier == 'com.github.Electron' || kMDItemCFBundleIdentifier == 'com.electron.*'"],
        { encoding: "utf8" },
      );
      values.push(
        ...discoveredApps
          .split("\n")
          .filter(Boolean)
          .map((appPath) => join(appPath, "Contents/MacOS/Electron")),
      );
    } catch {
       
    }
  }
  return values.filter((value) => typeof value === "string" && value.length > 0);
}

if (stopRequested) {
  stopExistingInstance();
  process.exit(0);
}

const electronPath = candidates().find((candidate) => existsSync(candidate));
if (!electronPath) {
  console.error("App startup failed: Electron runtime not found.");
  console.error("Please set APP_ELECTRON_EXEC_PATH or ELECTRON_EXEC_PATH pointing to electron.exe.");
  process.exit(1);
}

assertNoExistingInstance();
writeState(null, null);
process.once("exit", removeState);

if (noBuild && existsSync(join(root, "dist/main/index.js"))) {
  console.log("\n>>> [App] Skipping bundle build; using existing dist output.");
} else {
  if (noBuild) {
    console.log("\n>>> [App] No existing dist/main/index.js found; building desktop bundles first...");
  } else {
    console.log("\n>>> [App] Building native desktop bundles (main, preload, workbench.html)...");
  }
  try {
    execFileSync(
      process.execPath,
      ["--max-old-space-size=4096", join(root, "node_modules/electron-vite/bin/electron-vite.js"), "build"],
      {
        cwd: root,
        stdio: "inherit",
        env: process.env,
      },
    );
    execFileSync(
      process.execPath,
      ["--experimental-strip-types", join(root, "scripts/buildRenderer.ts")],
      {
        cwd: root,
        stdio: "inherit",
        env: process.env,
      },
    );
  } catch (error) {
    removeState();
    throw error;
  }
}

console.log("\n>>> [App] Starting Desktop Application window (Zero localhost / Pure Native Desktop)...");

const electronArgs = [root];
const spawnEnv = { ...process.env, NODE_ENV: "production" };
if (fresh) {
  const hash = createHash("sha256").update(root.toLowerCase()).digest("hex").slice(0, 12);
  const freshUserDataDir = join(tmpdir(), `app-fresh-userdata-${hash}`);
  const freshAgentRootDir = join(tmpdir(), `app-fresh-home-${hash}`);
  rmSync(freshUserDataDir, { recursive: true, force: true });
  rmSync(freshAgentRootDir, { recursive: true, force: true });
  mkdirSync(freshUserDataDir, { recursive: true });
  mkdirSync(join(freshAgentRootDir, "agent"), { recursive: true });
  electronArgs.push(`--user-data-dir=${freshUserDataDir}`);
  spawnEnv.PI_APP_DATA_DIR = freshAgentRootDir;
  spawnEnv.PI_HOME = freshAgentRootDir;
  spawnEnv.APP_AGENT_DIR = join(freshAgentRootDir, "agent");
  console.log(`\n>>> [App] Fresh new-user profile: ${freshUserDataDir}`);
  console.log(`>>> [App] Fresh agent home: ${freshAgentRootDir}`);
}

const child = spawn(electronPath, electronArgs, {
  cwd: root,
  env: spawnEnv,
  stdio: "inherit",
});
writeState(child.pid ?? null, electronPath);
child.once("error", (error) => {
  removeState();
  console.error(`App Electron desktop process failed: ${error.message}`);
  process.exit(1);
});
child.once("exit", (code, signal) => {
  removeState();
  process.exit(code ?? (signal ? 1 : 0));
});
