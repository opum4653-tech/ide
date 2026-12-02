/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { PluginBundle, PluginEntryOptions, PluginPatch } from "./index";

export interface BundleManifestField {
  patch?: string;
   
  entries?: PluginEntryOptions[];
   
  patches?: PluginPatch[][];
   
  scope?: Record<string, unknown>;
}

export interface BundleManifest {
  specifier: string;
   
  dir: string;
  field: BundleManifestField;

  manifestField?: "ninide" | "dsh";
}

export interface ReadBundleManifestOptions {
   
  importer?: (specifier: string) => string | Promise<string>;
   
  patchLoader?: (path: string) => Promise<string>;
   
  scope?: Record<string, unknown>;
}

const MANIFEST_FIELDS = ["ninide", "dsh"] as const;

export async function readBundleManifest(
  specifier: string,
  options: ReadBundleManifestOptions = {},
): Promise<BundleManifest> {
  const importer = options.importer ?? (await defaultImporter());
  const resolved = await importer(specifier);
  const pkgPath = await findPackageJson(resolved);
  if (!pkgPath) {
    throw new Error(`bundle-manifest: cannot locate package.json from ${specifier} (resolved to ${resolved})`);
  }
  const { readFile } = await import("node:fs/promises");
  const { dirname } = await import("node:path");
  const pkgRaw = await readFile(pkgPath, "utf-8");
  let pkg: Record<string, unknown>;
  try {
    pkg = JSON.parse(pkgRaw) as Record<string, unknown>;
  } catch (error) {
    throw new Error(`bundle-manifest: failed to parse ${pkgPath}: ${String(error)}`);
  }
  let chosenField: string | null = null;
  let bundle: BundleManifestField | undefined;
  for (const name of MANIFEST_FIELDS) {
    const value = pkg[name] as { bundle?: BundleManifestField } | undefined;
    if (value && typeof value === "object" && value.bundle) {
      chosenField = name;
      bundle = value.bundle;
      break;
    }
  }
  if (!bundle) {
    throw new Error(`bundle-manifest: ${pkgPath} does not declare any of ${MANIFEST_FIELDS.map((n) => `"${n}.bundle"`).join(", ")}`);
  }
  return {
    specifier,
    dir: dirname(pkgPath),
    field: bundle,
    manifestField: (chosenField as "ninide" | "dsh") ?? "ninide",
  };
}

export async function manifestToBundle(
  manifest: BundleManifest,
  options: ReadBundleManifestOptions & { patchLoader?: (path: string) => Promise<string> } = {},
): Promise<PluginBundle> {
  const { field, dir } = manifest;
  if (field.patch) {
    const { isAbsolute, resolve } = await import("node:path");
    const patchPath = isAbsolute(field.patch) ? field.patch : resolve(dir, field.patch);
    const source = await (options.patchLoader ?? (await defaultPatchLoader()))(patchPath);
    const { parseCordisPatch, patchRowsToNinIDE } = await import("./yamlPatch");
    const parsed = parseCordisPatch(source);
    const layers = parsed.layers.map((layer) => patchRowsToNinIDE(layer.rows, {
      ...(field.scope ?? {}),
      ...(options.scope ?? {}),
    })) as PluginPatch[][];
    return { entries: [], patches: layers };
  }
  return {
    entries: field.entries ?? [],
    patches: field.patches ?? [],
  };
}

async function defaultImporter(): Promise<(specifier: string) => string> {
  const { createRequire } = await import("node:module");
  const req = createRequire(import.meta.url);
  return (specifier: string) => req.resolve(specifier);
}

async function defaultPatchLoader(): Promise<(path: string) => Promise<string>> {
  const { readFile } = await import("node:fs/promises");
  return async (path: string) => readFile(path, "utf-8");
}

async function findPackageJson(path: string): Promise<string | null> {
  const { readFile } = await import("node:fs/promises");
  const { basename, dirname: dir } = await import("node:path");
   
  if (basename(path) === "package.json") {
    try {
      await readFile(path, "utf-8");
      return path;
    } catch {
      return null;
    }
  }
  let current = path;
  for (let i = 0; i < 16; i++) {
    const candidate = `${current}/package.json`;
    try {
      await readFile(candidate, "utf-8");
      return candidate;
    } catch {
       
    }
    const parent = dir(current);
    if (parent === current) return null;
    current = parent;
  }
  return null;
}
