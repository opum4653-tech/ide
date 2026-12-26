/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createPackageWithOptions } from "@electron/asar";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(scriptDir, "..");
const outDir = join(repoRoot, "release");
const stageDir = join(outDir, "win-unpacked");
const resourcesDir = join(stageDir, "resources");
const appDir = join(resourcesDir, "app");
const dirOnly = process.argv.includes("--dir-only");
const useLegacyPeerDeps = process.argv.includes("--legacy-peer-deps");

interface RootPackageJson {
  name: string;
  version: string;
  description?: string;
  main: string;
  type?: string;
  productName?: string;
  dependencies?: Record<string, string>;
  overrides?: Record<string, unknown>;
}

interface ProductManifest {
  nameShort: string;
  nameLong: string;
  applicationName: string;
  appId: string;
  urlProtocol: string;
  version: string;
}

function readProductManifest(): ProductManifest {
  const productPath = join(repoRoot, "product.json");
  return JSON.parse(readFileSync(productPath, "utf8")) as ProductManifest;
}

function firstExistingPath(paths: string[]): string | null {
  for (const p of paths) {
    if (existsSync(p)) return p;
  }
  return null;
}

function stageCliShims(product: ProductManifest): void {
  const binDir = join(stageDir, "bin");
  mkdirSync(binDir, { recursive: true });
  const rustCliExe = firstExistingPath([
    join(repoRoot, "native", "target", "x86_64-pc-windows-msvc", "release", "cli.exe"),
    join(repoRoot, "native", "target", "x86_64-pc-windows-gnu", "release", "cli.exe"),
    join(repoRoot, "native", "target", "release", "cli.exe"),
  ]);
  if (rustCliExe) {
    cpSync(rustCliExe, join(binDir, `${product.applicationName}.exe`));
    log(`Staged native Rust CLI binary bin/${product.applicationName}.exe`);
  }
  const exeName = `${product.nameShort}.exe`;
  const cmdShim = rustCliExe
    ? `@echo off\r\n"%~dp0${product.applicationName}.exe" %*\r\n`
    : `@echo off\r\nsetlocal\r\nset "ELECTRON_RUN_AS_NODE="\r\n"%~dp0..\\${exeName}" %*\r\nendlocal\r\n`;
  writeFileSync(join(binDir, `${product.applicationName}.cmd`), cmdShim, "utf8");
  const shShim = `#!/usr/bin/env sh\nBIN_DIR="$(cd "$(dirname "$0")" && pwd)"\nunset ELECTRON_RUN_AS_NODE\nexec "$BIN_DIR/../${exeName}" "$@"\n`;
  writeFileSync(join(binDir, product.applicationName), shShim, "utf8");
}

function log(msg: string): void {
  console.log(`[packageWindows] ${msg}`);
}

function findInnoSetupCompiler(): string | null {
  const candidates = [
    "C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe",
    "C:\\Program Files\\Inno Setup 6\\ISCC.exe",
    join(process.env.LOCALAPPDATA ?? "", "Programs", "Inno Setup 6", "ISCC.exe"),
  ];
  for (const candidate of candidates) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

function copyNativeBinaries(srcRoot: string, dstRoot: string, relPkg: string): void {
  const srcPkg = join(srcRoot, "node_modules", relPkg);
  const dstPkg = join(dstRoot, "node_modules", relPkg);
  if (!existsSync(srcPkg) || !existsSync(dstPkg)) return;

  const walk = (src: string, dst: string): void => {
    for (const entry of readdirSync(src, { withFileTypes: true })) {
      const s = join(src, entry.name);
      const d = join(dst, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === "node_modules") continue;
        walk(s, d);
      } else if (entry.name.endsWith(".node") || entry.name.endsWith(".exe") || entry.name.endsWith(".dll")) {
        mkdirSync(dirname(d), { recursive: true });
        cpSync(s, d, { force: true });
      }
    }
  };
  walk(srcPkg, dstPkg);
}

function verifyRuntimePayload(pkg: RootPackageJson, exeFileName: string, appBinName: string): void {
  const requiredFiles = [
    join(stageDir, exeFileName),
    join(stageDir, "bin", `${appBinName}.cmd`),
    join(stageDir, "bin", appBinName),
    join(appDir, "package.json"),
    join(appDir, "dist", "main", "bootstrap.js"),
    join(appDir, "dist", "main", "index.js"),
    join(appDir, "dist", "main", "worker.js"),
    join(appDir, "dist", "preload", "index.cjs"),
    join(appDir, "dist", "renderer", "workbench.html"),
  ];
  for (const file of requiredFiles) {
    if (!existsSync(file)) {
      throw new Error(`Missing required payload file: ${file}`);
    }
  }

  const missingDeps: string[] = [];
  for (const dep of Object.keys(pkg.dependencies ?? {})) {
    const depPkgJson = join(appDir, "node_modules", dep, "package.json");
    if (!existsSync(depPkgJson)) {
      missingDeps.push(dep);
    }
  }
  if (missingDeps.length > 0) {
    throw new Error(`Missing production dependencies in resources/app/node_modules: ${missingDeps.join(", ")}`);
  }

  // Verify the exact nested import that previously crashed the asar build.
  const nestedMarkedCjk = join(appDir, "node_modules", "@earendil-works", "pi-tui", "node_modules", "marked-cjk-friendly", "package.json");
  const rootMarkedCjk = join(appDir, "node_modules", "marked-cjk-friendly", "package.json");
  if (!existsSync(nestedMarkedCjk) && !existsSync(rootMarkedCjk)) {
    throw new Error("Missing 'marked-cjk-friendly' required by @earendil-works/pi-tui");
  }

  // Remove lockfile copy from final app payload after clean install.
  rmSync(join(appDir, "package-lock.json"), { force: true });
  log(`Verified ${Object.keys(pkg.dependencies ?? {}).length} direct runtime dependencies and marked-cjk-friendly.`);
}

// VS Code .moduleignore-style pruning. Keep `doc/` (yaml ships JS in dist/doc/) but drop `docs/`.
const PRUNE_DIRS = new Set(["test", "tests", "__tests__", "example", "examples", ".github", "docs"]);
const PRUNE_EXTS = [".map", ".d.ts", ".d.cts", ".d.mts", ".md", ".markdown", ".flow", ".tsbuildinfo", ".pdb", ".obj", ".tlog"];
// Tree-sitter grammars used by src/app/code/electronMain/host/context/treeSitterGrammars.ts.
const KEEP_TREE_SITTER_WASMS = new Set([
  "tree-sitter-typescript.wasm",
  "tree-sitter-tsx.wasm",
  "tree-sitter-javascript.wasm",
  "tree-sitter-python.wasm",
  "tree-sitter-php.wasm",
  "tree-sitter-go.wasm",
  "tree-sitter-rust.wasm",
  "tree-sitter-java.wasm",
  "tree-sitter-c_sharp.wasm",
  "tree-sitter-c.wasm",
  "tree-sitter-cpp.wasm",
  "tree-sitter-ruby.wasm",
  "tree-sitter-kotlin.wasm",
  "tree-sitter-swift.wasm",
  "tree-sitter-dart.wasm",
  "tree-sitter-scala.wasm",
]);
const ASAR_UNPACK_GLOB =
  "{**/node-pty/**,**/@vscode/ripgrep/**,**/@vscode/ripgrep-*/**,**/*.node,**/*.exe,**/*.dll,**/*.wasm}";

function pruneNodeModules(root: string): number {
  let removed = 0;
  const walk = (dir: string, insideTypescript: boolean): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (PRUNE_DIRS.has(entry.name.toLowerCase())) {
          rmSync(full, { recursive: true, force: true });
          removed += 1;
          continue;
        }
        walk(full, insideTypescript || entry.name === "typescript");
      } else {
        const lower = entry.name.toLowerCase();
        const keepTsStdlib = insideTypescript && /^lib.*\.d\.ts$/u.test(lower);
        if (keepTsStdlib) continue;
        if (lower.endsWith(".ts") || PRUNE_EXTS.some((ext) => lower.endsWith(ext))) {
          rmSync(full, { force: true });
          removed += 1;
        }
      }
    }
  };
  const nm = join(root, "node_modules");
  if (existsSync(nm)) walk(nm, false);
  const tsOut = join(nm, "tree-sitter-wasms", "out");
  if (existsSync(tsOut)) {
    for (const name of readdirSync(tsOut)) {
      if (name.endsWith(".wasm") && !KEEP_TREE_SITTER_WASMS.has(name)) {
        rmSync(join(tsOut, name), { force: true });
        removed += 1;
      }
    }
  }
  // Drop non-x64 Windows prebuilds from node-pty (saves ~28 MB).
  const ptyPrebuilds = join(nm, "node-pty", "prebuilds");
  if (existsSync(ptyPrebuilds)) {
    for (const archDir of ["darwin-arm64", "darwin-x64", "win32-arm64", "linux-x64", "linux-arm64"]) {
      const target = join(ptyPrebuilds, archDir);
      if (existsSync(target)) {
        rmSync(target, { recursive: true, force: true });
        removed += 1;
      }
    }
  }
  return removed;
}

async function packNodeModulesAsar(root: string): Promise<void> {
  const nm = join(root, "node_modules");
  const archive = join(root, "node_modules.asar");
  rmSync(archive, { force: true });
  rmSync(`${archive}.unpacked`, { recursive: true, force: true });
  await createPackageWithOptions(nm, archive, { unpack: ASAR_UNPACK_GLOB, dot: true });
  rmSync(nm, { recursive: true, force: true });
  if (!existsSync(archive)) {
    throw new Error(`Missing node_modules.asar after packing: ${archive}`);
  }
  log("Packed node_modules into node_modules.asar (native binaries and wasm unpacked)");
}

async function main(): Promise<void> {
  const pkgPath = join(repoRoot, "package.json");
  const lockPath = join(repoRoot, "package-lock.json");
  const electronDist = join(repoRoot, "node_modules", "electron", "dist");
  const distDir = join(repoRoot, "dist");

  if (!existsSync(lockPath)) {
    throw new Error("package-lock.json not found. Run npm install first.");
  }
  if (!existsSync(electronDist)) {
    const installScript = join(repoRoot, "node_modules", "electron", "install.js");
    if (!existsSync(installScript)) {
      throw new Error("node_modules/electron/dist and install.js not found. Run npm ci first.");
    }
    // Electron 44 uses optional native `@electron-internal/extract-zip`; fall back to `extract-zip`
    // when `@electron-internal/extract-zip` is unavailable so pure `npm ci` works without patch-package.
    const installSrc = readFileSync(installScript, "utf8");
    const patchedSrc = installSrc.replace(
      "const { extract } = require('@electron-internal/extract-zip');",
      "const extract = require('extract-zip');",
    );
    if (patchedSrc !== installSrc) {
      writeFileSync(installScript, patchedSrc, "utf8");
    }
    log("node_modules/electron/dist missing; running electron/install.js...");
    execFileSync(process.execPath, [installScript], {
      cwd: repoRoot,
      stdio: "inherit",
    });
    if (!existsSync(electronDist)) {
      throw new Error("node_modules/electron/dist still missing after running electron/install.js.");
    }
  }
  if (!existsSync(join(distDir, "main", "index.js"))) {
    throw new Error("dist/main/index.js not found. Run npm run build first.");
  }

  const rootPkg = JSON.parse(readFileSync(pkgPath, "utf8")) as RootPackageJson;
  const productManifest = readProductManifest();
  const version = rootPkg.version;
  const exeFileName = `${productManifest.nameShort}.exe`;

  log(`Staging flat VS Code-style payload for Ninsor ${version}...`);
  rmSync(stageDir, { recursive: true, force: true });
  mkdirSync(resourcesDir, { recursive: true });

  // 1. Copy Electron runtime and rename electron.exe -> Ninsor.exe (no app.asar).
  cpSync(electronDist, stageDir, { recursive: true });
  const defaultAppAsar = join(resourcesDir, "default_app.asar");
  if (existsSync(defaultAppAsar)) {
    rmSync(defaultAppAsar, { force: true });
  }
  const electronExe = join(stageDir, "electron.exe");
  const targetExe = join(stageDir, exeFileName);
  if (existsSync(electronExe)) {
    renameSync(electronExe, targetExe);
  }
  stageCliShims(productManifest);

  // Embed Ninsor icon & Windows version metadata directly onto Ninsor.exe (matching VS Code).
  const iconPath = join(repoRoot, "build", "icon.ico");
  if (existsSync(targetExe) && existsSync(iconPath)) {
    try {
      const { rcedit: rceditFn } = await import("rcedit");
      await rceditFn(targetExe, {
        icon: iconPath,
        "version-string": {
          CompanyName: `${productManifest.nameShort} contributors`,
          FileDescription: productManifest.nameLong,
          ProductName: productManifest.nameLong,
          OriginalFilename: exeFileName,
        },
        "file-version": version,
        "product-version": version,
      });
      log(`Embedded icon and version metadata into ${exeFileName}`);
    } catch (err) {
      log(`Warning: rcedit failed (${err instanceof Error ? err.message : String(err)})`);
    }
  }

  // 2. Copy static resources matching VS Code layout.
  const extensionsSrc = join(repoRoot, "resources", "extensions");
  if (existsSync(extensionsSrc)) {
    cpSync(extensionsSrc, join(resourcesDir, "extensions"), { recursive: true });
  }
  const privacySrc = join(repoRoot, "docs", "PRIVACY.md");
  if (existsSync(privacySrc)) {
    cpSync(privacySrc, join(resourcesDir, "PRIVACY.md"));
  }
  const iconPngSrc = join(repoRoot, "build", "icon.png");
  if (existsSync(iconPngSrc)) {
    cpSync(iconPngSrc, join(resourcesDir, "app-icon.png"));
  }
  const iconIcoSrc = join(repoRoot, "build", "icon.ico");
  if (existsSync(iconIcoSrc)) {
    cpSync(iconIcoSrc, join(resourcesDir, "app-icon.ico"));
  }
  const winSandboxSrc = join(repoRoot, "resources", "windowsSandbox");
  if (existsSync(winSandboxSrc)) {
    cpSync(winSandboxSrc, join(resourcesDir, "windowsSandbox"), { recursive: true });
  }
  const rustSandboxExe = firstExistingPath([
    join(repoRoot, "native", "target", "x86_64-pc-windows-msvc", "release", "sandbox.exe"),
    join(repoRoot, "native", "target", "x86_64-pc-windows-gnu", "release", "sandbox.exe"),
    join(repoRoot, "native", "target", "release", "sandbox.exe"),
  ]);
  if (rustSandboxExe) {
    mkdirSync(join(resourcesDir, "windowsSandbox"), { recursive: true });
    cpSync(rustSandboxExe, join(resourcesDir, "windowsSandbox", "sandbox.exe"));
  }
  const nativeSrcDir = join(repoRoot, "native");
  const nativeJs = join(nativeSrcDir, "indexer.js");
  if (existsSync(nativeJs)) {
    const nativeDstDir = join(resourcesDir, "native");
    mkdirSync(nativeDstDir, { recursive: true });
    for (const file of readdirSync(nativeSrcDir)) {
      if (file === "package.json" || file === "indexer.js" || file === "indexer.d.ts" || file.endsWith(".node")) {
        cpSync(join(nativeSrcDir, file), join(nativeDstDir, file));
      }
    }
  }

  // 3. Stage resources/app/ with compiled dist + stripped runtime package.json.
  mkdirSync(appDir, { recursive: true });
  cpSync(distDir, join(appDir, "dist"), { recursive: true });

  // Copy full package.json + package-lock.json first so `npm ci --omit=dev`
  // sees an exact lockfile match; strip devDependencies after install.
  cpSync(pkgPath, join(appDir, "package.json"));
  cpSync(lockPath, join(appDir, "package-lock.json"));

  // 4. Install exact production dependency closure inside resources/app/node_modules.
  log("Installing production node_modules inside resources/app/ via npm ci --omit=dev...");
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  const npmArgs = ["ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"];
  if (useLegacyPeerDeps) npmArgs.push("--legacy-peer-deps");
  execFileSync(npmCmd, npmArgs, {
    cwd: appDir,
    stdio: "inherit",
    shell: process.platform === "win32",
  });

  const runtimePkg: RootPackageJson = {
    name: rootPkg.name,
    version: rootPkg.version,
    description: rootPkg.description,
    main: "./dist/main/bootstrap.js",
    type: rootPkg.type,
    productName: "Ninsor",
    dependencies: rootPkg.dependencies,
    overrides: rootPkg.overrides,
  };
  writeFileSync(join(appDir, "package.json"), JSON.stringify(runtimePkg, null, 2) + "\n", "utf8");

  // 5. Carry over compiled native binaries from root node_modules.
  for (const nativePkg of ["node-pty", "bufferutil", "utf-8-validate", "@vscode/ripgrep", "esbuild"]) {
    copyNativeBinaries(repoRoot, appDir, nativePkg);
  }

  // 6. Verify payload integrity, prune non-runtime junk, then pack node_modules like VS Code.
  verifyRuntimePayload(rootPkg, exeFileName, productManifest.applicationName);
  const pruned = pruneNodeModules(appDir);
  log(`Pruned ${pruned} non-runtime files/dirs from resources/app/node_modules`);
  await packNodeModulesAsar(appDir);
  log(`Flat payload ready at ${stageDir}`);

  if (dirOnly) {
    return;
  }

  // 7. Build Windows installer with Inno Setup (same technology as VS Code).
  const iscc = findInnoSetupCompiler();
  if (!iscc) {
    throw new Error("Inno Setup 6 (ISCC.exe) not found. Install Inno Setup 6 to build the installer.");
  }
  const issPath = join(repoRoot, "build", "win", "setup.iss");
  log(`Compiling Inno Setup installer via ${iscc}...`);
  execFileSync(
    iscc,
    [
      `/DAppVersion=${version}`,
      `/DNameShort=${productManifest.nameShort}`,
      `/DNameLong=${productManifest.nameLong}`,
      `/DApplicationName=${productManifest.applicationName}`,
      `/DExeBasename=${productManifest.nameShort}`,
      `/DAppUserId=${productManifest.appId}`,
      `/DUrlProtocol=${productManifest.urlProtocol}`,
      `/DRegValueName=${productManifest.nameShort}`,
      issPath,
    ],
    {
      cwd: repoRoot,
      stdio: "inherit",
    },
  );

  const installerPath = join(outDir, `${productManifest.nameShort}-${version}-setup.exe`);
  if (!existsSync(installerPath)) {
    throw new Error(`Expected installer not found: ${installerPath}`);
  }
  log(`Installer built successfully: ${installerPath}`);
}

void main();
