/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { listPlugins } from "../../ninsorAgent/ninsorAgentResources";
import { isPathWithin } from "../../../../../platform/agent/node/host/core/hostPaths";
import type { NinsorAgentExtensionStatus } from "../../ninsorAgent/ninsorAgentExtensions";
import type { AgentHostState } from "../../../../../platform/agent/node/host/core/stateShape";

export async function syncMarketplaceNinsorExtensionStatuses(
  state: AgentHostState,
  listPluginsFn: (cwd?: string | null) => Promise<Awaited<ReturnType<typeof listPlugins>>> = listPlugins,
): Promise<void> {
  const plugins = await listPluginsFn(state.cwd);
  const marketplaceRoots = new Set(plugins.map((plugin) => resolve(plugin.root)));
  const profileRoots = new Set([...state.profilePackagePaths, ...state.profileNinsorPackagePaths].map((path) => resolve(path)));
  state.ninsorAgentExtensionStatuses = state.ninsorAgentExtensionStatuses.map((status) => {
    const root = status.sourceBaseDir ? resolve(status.sourceBaseDir) : undefined;
    const plugin = plugins.find((entry) => root === resolve(entry.root) || (status.source ? isPathWithin(entry.root, status.source) : false));
    if (!plugin) return status;
    if (!plugin.enabled) {
      return {
        ...status,
        state: "disabled" as const,
        managed: true,
        packageName: plugin.name,
        ...(plugin.version ? { version: plugin.version } : {}),
        sourceScope: plugin.scope,
        sourceOrigin: "package" as const,
        sourceBaseDir: plugin.root,
        health: "degraded" as const,
        disabledReason: "user" as const,
        commands: [],
        toolCount: 0,
        error: undefined,
      };
    }
    const nextStatus: NinsorAgentExtensionStatus = {
      ...status,
      managed: true,
      packageName: plugin.name,
      ...(plugin.version ? { version: plugin.version } : {}),
      sourceScope: plugin.scope,
      sourceOrigin: "package" as const,
      sourceBaseDir: plugin.root,
      health: status.health ?? (status.state === "failed" ? "failed" : "healthy"),
    };
    return nextStatus;
  }).filter((status) => {
    if (!status.sourceBaseDir) return true;
    const root = resolve(status.sourceBaseDir);
    if (profileRoots.has(root)) return true;
    if (marketplaceRoots.has(root)) return true;
    return status.managed === false;
  });

  const disabledPlugins = plugins.filter((entry) => !entry.enabled);
  const extensionsPresence = await Promise.all(
    disabledPlugins.map(async (plugin) => {
      const packageRoot = resolve(plugin.root);
      let isDir = false;
      try {
        isDir = (await stat(join(packageRoot, "extensions"))).isDirectory();
      } catch {
        isDir = false;
      }
      return { plugin, packageRoot, hasExtensions: isDir };
    }),
  );
  for (const { plugin, packageRoot, hasExtensions } of extensionsPresence) {
    if (!hasExtensions || state.ninsorAgentExtensionStatuses.some((status) => status.sourceBaseDir && resolve(status.sourceBaseDir) === packageRoot)) continue;
    state.ninsorAgentExtensionStatuses.push({
      id: plugin.id ?? plugin.name,
      name: plugin.name,
      kind: "pi",
      state: "disabled",
      source: packageRoot,
      builtIn: false,
      managed: true,
      packageName: plugin.name,
      sourceScope: plugin.scope,
      sourceOrigin: "package",
      sourceBaseDir: packageRoot,
      health: "degraded",
      disabledReason: "user",
      commands: [],
      toolCount: 0,
      hookCount: plugin.hookCount,
    });
  }
}
