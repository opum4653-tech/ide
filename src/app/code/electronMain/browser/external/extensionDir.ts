/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cpSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { agentHome } from "@app/storage";

export const BRIDGE_EXTENSION_NAME = "ninide-browser-bridge";

export function bundledExtensionCandidates(): string[] {
  const candidates: string[] = [];
  const resourcesPath = (process as { resourcesPath?: string }).resourcesPath;
  if (resourcesPath) {
    candidates.push(join(resourcesPath, "extensions", BRIDGE_EXTENSION_NAME));
  }
  candidates.push(join(process.cwd(), "resources", "extensions", BRIDGE_EXTENSION_NAME));
  try {
    const here = dirname(fileURLToPath(import.meta.url));
    candidates.push(resolve(here, "../../../../../../resources/extensions", BRIDGE_EXTENSION_NAME));
    candidates.push(resolve(here, "../../resources/extensions", BRIDGE_EXTENSION_NAME));
    candidates.push(resolve(here, "../../../resources/extensions", BRIDGE_EXTENSION_NAME));
  } catch {
    // import.meta.url can be unavailable in some bundle formats
  }
  return Array.from(new Set(candidates));
}

export function findBundledExtensionDir(): string | null {
  for (const candidate of bundledExtensionCandidates()) {
    if (existsSync(join(candidate, "manifest.json"))) return candidate;
  }
  return null;
}

/**
 * Copies the bundled unpacked extension into the stable agent data folder so the browser
 * "Load unpacked" dialog always points to a known path, even in the packaged app.
 */
export function materializeExtensionDir(): string {
  const bundled = findBundledExtensionDir();
  if (!bundled) {
    throw new Error(
      `The bundled ${BRIDGE_EXTENSION_NAME} extension folder was not found. Reinstall NinIDE or copy resources/extensions/${BRIDGE_EXTENSION_NAME} manually.`,
    );
  }
  const target = join(agentHome(), "browser", "extensions", BRIDGE_EXTENSION_NAME);
  const srcManifest = join(bundled, "manifest.json");
  const dstManifest = join(target, "manifest.json");
  let needsCopy = !existsSync(dstManifest);
  if (!needsCopy) {
    try {
      needsCopy = readFileSync(srcManifest, "utf8") !== readFileSync(dstManifest, "utf8");
    } catch {
      needsCopy = true;
    }
  }
  if (needsCopy) {
    mkdirSync(dirname(target), { recursive: true });
    cpSync(bundled, target, { recursive: true, force: true });
  }
  return target;
}
