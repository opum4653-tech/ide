/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { builtinModules, createRequire } from "node:module";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import * as esbuild from "esbuild";
import ts from "typescript";

const repoRoot = resolve(import.meta.dirname, "..");
const outDir = resolve(repoRoot, "dist/renderer");
const entryFile = resolve(repoRoot, "src/app/code/electronBrowser/main.tsx");
const htmlTemplatePath = resolve(repoRoot, "src/app/code/electronBrowser/workbench.html");
const staticAssetsDir = resolve(repoRoot, "resources/static");
const requireFromRoot = createRequire(resolve(repoRoot, "package.json"));

function loadTsconfigAliases(): Record<string, string> {
  const tsconfigPath = resolve(repoRoot, "tsconfig.json");
  const parsed = ts.getParsedCommandLineOfConfigFile(tsconfigPath, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (d) => {
      throw new Error(ts.flattenDiagnosticMessageText(d.messageText, "\n"));
    },
  });
  if (!parsed) throw new Error(`Failed to load ${tsconfigPath}`);
  const paths = parsed.options.paths ?? {};
  const base = parsed.options.pathsBasePath || repoRoot;
  const out: Record<string, string> = {
    "@": resolve(repoRoot, "src/app/workbench/browser"),
  };
  for (const [alias, targets] of Object.entries(paths)) {
    if (!Array.isArray(targets) || targets.length === 0) continue;
    const key = alias.replace(/\/?\*$/, "");
    const val = String(targets[0]).replace(/\/?\*$/, "");
    out[key] = val.startsWith(".") ? resolve(base, val) : val;
  }
  return out;
}

const NODE_BUILTINS = new Set([
  ...builtinModules,
  ...builtinModules.map((m) => `node:${m}`),
  "electron",
]);

export function isFirstPartySrcImporter(
  rootDir: string,
  importer?: string,
  cwd: string = rootDir,
): boolean {
  if (!importer || importer.startsWith("\0")) return false;
  const resolvedRootSrc = resolve(rootDir, "src");
  const resolvedImporter = isAbsolute(importer) ? resolve(importer) : resolve(cwd, importer);
  const rel = relative(resolvedRootSrc, resolvedImporter).replace(/\\/g, "/");
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return false;
  return !rel.split("/").includes("node_modules");
}

function isForbiddenRendererSpecifier(specifier: string): boolean {
  return (
    specifier === "electron" ||
    specifier.startsWith("electron/") ||
    specifier.startsWith("node:") ||
    NODE_BUILTINS.has(specifier)
  );
}

function nodeExternalPlugin(): esbuild.Plugin {
  return {
    name: "app:node-external-stub",
    setup(build) {
      build.onResolve({ filter: /.*/ }, (args) => {
        if (isForbiddenRendererSpecifier(args.path)) {
          if (isFirstPartySrcImporter(repoRoot, args.importer)) {
            throw new Error(
              `[buildRenderer] Forbidden "${args.path}" import in first-party renderer source: ${args.importer}`,
            );
          }
          return { path: args.path, namespace: "app-node-stub" };
        }
        return undefined;
      });
      build.onLoad({ filter: /.*/, namespace: "app-node-stub" }, () => ({
        contents: `
          function Noop() { this._listeners = []; }
          Noop.prototype.on = function() { return this; };
          Noop.prototype.once = function() { return this; };
          Noop.prototype.off = function() { return this; };
          Noop.prototype.emit = function() { return false; };
          Noop.prototype.removeAllListeners = function() { return this; };
          const handler = {
            get(_t, prop) {
              if (prop === "__esModule") return true;
              if (prop === "default") return Noop;
              if (prop === "EventEmitter") return Noop;
              if (prop === "platform") return () => "browser";
              if (prop === "cpus") return () => [];
              if (prop === "homedir") return () => "/";
              if (prop === "join" || prop === "resolve" || prop === "dirname") return (...a) => a.join("/") || "/";
              if (prop === "basename" || prop === "extname") return () => "";
              if (prop === "isAbsolute") return () => true;
              if (prop === "Buffer") return { from: () => [], alloc: () => [], isBuffer: () => false };
              if (prop === "constants") return {};
              return () => undefined;
            }
          };
          const proxy = new Proxy(Noop, handler);
          module.exports = proxy;
        `,
        loader: "js",
      }));
    },
  };
}

function monacoWorkerPlugin(): esbuild.Plugin {
  return {
    name: "app:monaco-file-worker",
    setup(build) {
      build.onResolve({ filter: /\?worker$/ }, (args) => {
        const cleanPath = args.path.replace(/\?worker$/, "");
        const resolved = requireFromRoot.resolve(cleanPath, {
          paths: [args.resolveDir, repoRoot],
        });
        return { path: resolved, namespace: "app-file-worker" };
      });
      build.onLoad({ filter: /.*/, namespace: "app-file-worker" }, async (args) => {
        const workerResult = await esbuild.build({
          entryPoints: [args.path],
          bundle: true,
          minify: true,
          splitting: false,
          format: "iife",
          platform: "browser",
          target: ["es2022"],
          write: false,
          define: {
            "process.env.NODE_ENV": '"production"',
          },
        });
        const code = workerResult.outputFiles[0]?.text ?? "";
        const workerName = basename(args.path);
        const workersDir = resolve(outDir, "assets/workers");
        mkdirSync(workersDir, { recursive: true });
        writeFileSync(resolve(workersDir, workerName), code, "utf8");
        return {
          contents: `
            export default class FileWorker {
              constructor() {
                return new Worker(new URL("/assets/workers/${workerName}", document.baseURI).href);
              }
            }
          `,
          loader: "js",
        };
      });
    },
  };
}

function rawAssetPlugin(): esbuild.Plugin {
  return {
    name: "app:raw-asset",
    setup(build) {
      build.onResolve({ filter: /\?raw$/ }, (args) => {
        const clean = args.path.replace(/\?raw$/, "");
        return {
          path: resolve(args.resolveDir, clean),
          namespace: "app-raw-asset",
        };
      });
      build.onLoad({ filter: /.*/, namespace: "app-raw-asset" }, (args) => ({
        contents: readFileSync(args.path, "utf8"),
        loader: "text",
      }));
    },
  };
}

function urlAssetPlugin(): esbuild.Plugin {
  return {
    name: "app:url-asset",
    setup(build) {
      build.onResolve({ filter: /\?url$/ }, (args) => {
        const clean = args.path.replace(/\?url$/, "");
        const resolved = requireFromRoot.resolve(clean, {
          paths: [args.resolveDir, repoRoot],
        });
        return { path: resolved, namespace: "app-url-asset" };
      });
      build.onLoad({ filter: /.*/, namespace: "app-url-asset" }, (args) => {
        const assetName = basename(args.path);
        const mediaDir = resolve(outDir, "assets/media");
        mkdirSync(mediaDir, { recursive: true });
        writeFileSync(resolve(mediaDir, assetName), readFileSync(args.path));
        return {
          contents: `export default new URL("/assets/media/${assetName}", document.baseURI).href;`,
          loader: "js",
        };
      });
    },
  };
}

function lucideSubpathPlugin(): esbuild.Plugin {
  return {
    name: "app:lucide-subpath",
    setup(build) {
      const lucideEntry = requireFromRoot.resolve("lucide-react");
      const lucideIconsDir = resolve(dirname(lucideEntry), "../esm/icons");
      build.onResolve({ filter: /^lucide-react\/dist\/esm\/icons\/[^.]+$/ }, (args) => {
        const iconName = args.path.split("/").pop();
        const target = resolve(lucideIconsDir, `${iconName}.mjs`);
        if (existsSync(target)) return { path: target };
        return undefined;
      });
    },
  };
}

function escapeHtml(text: string): string {
  return text.replace(
    /[&<>"']/g,
    (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] ?? ch,
  );
}

function renderSplashChars(text: string, startDelayMs: number, stepMs: number): string {
  return Array.from(text)
    .map((ch, index) => {
      const displayChar = ch === " " ? "&nbsp;" : escapeHtml(ch);
      const delayMs = startDelayMs + index * stepMs;
      return `<span class="app-splash-char animate__animated animate__fadeInUp animate__faster" style="animation-delay:${delayMs}ms">${displayChar}</span>`;
    })
    .join("");
}

function buildWorkbenchHtml(): string {
  const productManifest = JSON.parse(readFileSync(resolve(repoRoot, "product.json"), "utf8")) as {
    nameShort?: string;
  };
  const brandName = productManifest.nameShort || "App";
  const greetingMarkup = renderSplashChars("Welcome", 60, 24);
  const brandMarkup = renderSplashChars(brandName, 240, 24);
  const raw = readFileSync(htmlTemplatePath, "utf8");
  return raw
    .replace(/<title>.*?<\/title>/, `<title>${escapeHtml(brandName)}</title>`)
    .replace(
      /<span class="app-splash-greeting" data-splash-greeting>.*?<\/span>/,
      `<span class="app-splash-greeting" data-splash-greeting>${greetingMarkup}</span>`,
    )
    .replace(
      /<span class="app-splash-brand" data-splash-brand>.*?<\/span>/,
      `<span class="app-splash-brand" data-splash-brand>${brandMarkup}</span>`,
    )
    .replace(/href="\/assets\/appLogo\.svg"/g, 'href="./assets/appLogo.svg"')
    .replace(/src="\/assets\/appLogo\.svg"/g, 'src="./assets/appLogo.svg"')
    .replace(/href="\/assets\/codicons\/codicon\.css"/g, 'href="./assets/codicons/codicon.css"')
    .replace(/href="\.\/workbench\.css"/g, 'href="./workbench.desktop.main.css"')
    .replace(
      /<script\s+type="module"\s+src="\.\/main\.tsx"\s*><\/script>/g,
      '<script type="module" src="./workbench.desktop.main.js"></script>',
    );
}

async function run(): Promise<void> {
  const startedAt = Date.now();
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  if (existsSync(staticAssetsDir)) {
    cpSync(staticAssetsDir, outDir, { recursive: true });
  }

  const aliases = loadTsconfigAliases();
  const result = await esbuild.build({
    entryPoints: [entryFile],
    outdir: outDir,
    entryNames: "workbench.desktop.main",
    chunkNames: "chunks/[name]-[hash]",
    bundle: true,
    minify: true,
    splitting: true,
    format: "esm",
    platform: "browser",
    target: ["es2022"],
    sourcemap: false,
    metafile: false,
    tsconfig: resolve(repoRoot, "tsconfig.json"),
    alias: aliases,
    assetNames: "assets/media/[name]-[hash]",
    mainFields: ["browser", "module", "main"],
    conditions: ["browser", "import", "default"],
    loader: {
      ".ttf": "file",
      ".woff": "file",
      ".woff2": "file",
      ".eot": "file",
      ".svg": "file",
      ".png": "file",
      ".jpg": "file",
      ".gif": "file",
    },
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta": '{"env":{"DEV":false,"PROD":true,"MODE":"production"}}',
    },
    plugins: [rawAssetPlugin(), urlAssetPlugin(), lucideSubpathPlugin(), monacoWorkerPlugin(), nodeExternalPlugin()],
    logLevel: "warning",
  });

  if (result.errors.length > 0) {
    throw new Error(`Renderer esbuild failed with ${result.errors.length} error(s)`);
  }

  writeFileSync(resolve(outDir, "workbench.html"), buildWorkbenchHtml(), "utf8");
  const elapsedMs = Date.now() - startedAt;
  console.log(`[buildRenderer] Built code-split renderer in ${elapsedMs}ms -> ${dirname(resolve(outDir, "workbench.html"))}`);
}

void run().catch((err) => {
  console.error("[buildRenderer] Fatal:", err);
  process.exit(1);
});
