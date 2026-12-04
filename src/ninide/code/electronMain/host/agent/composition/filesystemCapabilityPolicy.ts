/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type FilesystemCapabilityPolicy = {
  allowed: boolean;
  reason: string;
  source: "env" | "manifest" | "default";
};

export const DEFAULT_FILESYSTEM_POLICY = "disabled-by-policy";

function interpretPolicyValue(raw: string, source: "env" | "manifest"): FilesystemCapabilityPolicy | null {
  const normalized = raw.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized === "allow" || normalized === "enabled" || normalized === "workspace-rw" || normalized === "true") {
    return { allowed: true, reason: `enabled-by-${source}`, source };
  }
  if (normalized === "deny" || normalized === "disabled" || normalized === DEFAULT_FILESYSTEM_POLICY || normalized === "false") {
    return { allowed: false, reason: DEFAULT_FILESYSTEM_POLICY, source };
  }
  return { allowed: false, reason: `unrecognized-policy:${normalized}`, source };
}

export function evaluateFilesystemCapabilityPolicy(
  overrides: { env?: NodeJS.ProcessEnv; manifestPolicy?: string } = {},
): FilesystemCapabilityPolicy {
  const env = overrides.env ?? (typeof process !== "undefined" ? process.env : {});
  const envRaw = env?.NINIDE_FS_CAPABILITY_POLICY;
  if (typeof envRaw === "string") {
    const parsed = interpretPolicyValue(envRaw, "env");
    if (parsed) return parsed;
  }
  if (typeof overrides.manifestPolicy === "string") {
    const parsed = interpretPolicyValue(overrides.manifestPolicy, "manifest");
    if (parsed) return parsed;
  }
  return { allowed: false, reason: DEFAULT_FILESYSTEM_POLICY, source: "default" };
}
