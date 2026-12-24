/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/bootstrap-esm.ts.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { createRequire, isBuiltin, registerHooks, type Module } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

function isBarePackageSpecifier(specifier: string): boolean {
  if (!specifier) return false;
  const first = specifier[0];
  if (first === "." || first === "/" || first === "#") return false;
  return !URL.canParse(specifier);
}

function packageNameOf(specifier: string): string {
  if (specifier[0] === "@") {
    const firstSlash = specifier.indexOf("/");
    if (firstSlash === -1) return specifier;
    const secondSlash = specifier.indexOf("/", firstSlash + 1);
    return secondSlash === -1 ? specifier : specifier.slice(0, secondSlash);
  }
  const slash = specifier.indexOf("/");
  return slash === -1 ? specifier : specifier.slice(0, slash);
}

/**
 * Resolves bare ESM package specifiers from resources/app/node_modules.asar,
 * the same layout VS Code uses for packaged builds. Does nothing in dev.
 */
export function registerAsarSupport(): void {
  if (!process.versions.electron) return;
  const appRoot = resolve(import.meta.dirname, "..", "..");
  const asarRoot = resolve(appRoot, "node_modules.asar");
  if (!existsSync(asarRoot)) return;
  const asarRequire = createRequire(resolve(asarRoot, "x.js"));
  const cache = new Map<string, Module.ResolveFnOutput>();

  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        !context.parentURL ||
        !isBarePackageSpecifier(specifier) ||
        isBuiltin(specifier) ||
        specifier === "electron" ||
        specifier.startsWith("electron/")
      ) {
        return nextResolve(specifier, context);
      }
      let parentPath: string;
      try {
        parentPath = fileURLToPath(context.parentURL);
      } catch {
        return nextResolve(specifier, context);
      }
      if (!parentPath.startsWith(asarRoot) && !parentPath.startsWith(appRoot)) {
        return nextResolve(specifier, context);
      }

      let defaultError: Error | undefined;
      try {
        const result = nextResolve(specifier, context);
        if (result.url.startsWith("file:")) {
          const resolved = fileURLToPath(result.url);
          if (resolved.startsWith(appRoot)) return result;
        } else {
          return result;
        }
      } catch (error) {
        defaultError = error instanceof Error ? error : new Error(String(error));
      }

      const cacheKey = `${specifier}|${context.parentURL}|${context.conditions.join(",")}`;
      const cached = cache.get(cacheKey);
      if (cached) return cached;

      try {
        const packageJsonPath = resolve(asarRoot, packageNameOf(specifier), "package.json");
        if (existsSync(packageJsonPath)) {
          try {
            const selfRef = nextResolve(specifier, {
              ...context,
              parentURL: pathToFileURL(packageJsonPath).href,
            });
            cache.set(cacheKey, selfRef);
            return selfRef;
          } catch {
            // Packages without exports cannot self-reference; resolve directly below.
          }
        }
        const resolved = asarRequire.resolve(specifier);
        const result = { url: pathToFileURL(resolved).href, shortCircuit: true };
        cache.set(cacheKey, result);
        return result;
      } catch (error) {
        throw defaultError ?? (error instanceof Error ? error : new Error(String(error)));
      }
    },
  });
}
