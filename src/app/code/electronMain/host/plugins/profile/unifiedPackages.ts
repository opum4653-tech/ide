/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  listProfilePackages,
  readAppProfile,
  updateUnifiedPluginManifest,
  type ProfilePackageInfo,
  type UnifiedPluginSurfaceKind,
} from "@app/plugin-host";
import {
  discoverRendererPluginManifest as discoverRendererPluginManifestFn,
} from "./rendererManifest";
import { type AgentHostState, type PiExtensionStatus } from "../../../../../../../packages/agents/main/src/core/stateShape";

let state: AgentHostState | null = null;
 
let discoverRendererPluginManifestImpl: (state: AgentHostState) => Promise<{ moduleId: string; disabled?: boolean }[]> = async () => [];

export interface InstallUnifiedPackagesDeps {
  state: AgentHostState;

  discoverRendererPluginManifest: (state: AgentHostState) => Promise<Array<{ moduleId: string; disabled?: boolean }>>;
}

export function installUnifiedPackages(deps: InstallUnifiedPackagesDeps): void {
  if (deps.state) state = deps.state;
  if (deps.discoverRendererPluginManifest) discoverRendererPluginManifestImpl = deps.discoverRendererPluginManifest;
}

export function __resetUnifiedPackagesForTest(): void {
  state = null;
  discoverRendererPluginManifestImpl = async () => [];
}

export async function profilePackages(): Promise<ProfilePackageInfo[]> {
  if (!state) throw new Error("profile/unified-packages: not installed");
  if (!state.profileOptions) throw new Error("app-profile: profile is not initialized");
  const packages = await listProfilePackages(state.profileOptions);
  const profile = await readAppProfile(state.profileOptions);
  const bundleNames = new Set(profile.bundles);
  const rendererEntries = await discoverRendererPluginManifestImpl(state);
  const piByPackage = new Map<string, PiExtensionStatus[]>();
  for (const extension of state.piExtensionStatuses) {
    if (!extension.packageName) continue;
    const rows = piByPackage.get(extension.packageName) ?? [];
    rows.push(extension);
    piByPackage.set(extension.packageName, rows);
  }
  return packages.map((entry) => {
    const loaded: UnifiedPluginSurfaceKind[] = [
      ...(entry.bundle && bundleNames.has(entry.name) ? ["bundle" as const] : []),
      ...(entry.pi && (piByPackage.get(entry.name) ?? []).some((extension) => extension.state === "loaded") ? ["pi" as const] : []),
      ...(entry.client && rendererEntries.some((renderer) => renderer.moduleId === entry.name && !renderer.disabled) ? ["renderer" as const] : []),
      ...(entry.remote && state!.profileRemoteContributions.has(entry.name) ? ["remote" as const] : []),
      ...(entry.typert && state!.profileTypertContributions.has(entry.name) ? ["typert" as const] : []),
      ...(entry.cordis && state!.deepSeekCordisSnapshot?.plugins.some((plugin) => plugin.name === entry.name && plugin.state === "active") ? ["cordis" as const] : []),
    ];
    const piFailed = (piByPackage.get(entry.name) ?? []).some((extension) => extension.state === "failed");
    return {
      ...entry,
      manifest: updateUnifiedPluginManifest(entry.manifest, {
        loaded,
        health: piFailed || entry.health === "degraded" ? "degraded" : "healthy",
      }),
    };
  });
}

export { discoverRendererPluginManifestFn };
