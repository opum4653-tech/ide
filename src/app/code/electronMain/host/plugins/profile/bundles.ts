/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { access } from "node:fs/promises";
import { join } from "node:path";

import {
  manifestToBundle,
  readBundleManifest,
  type PluginBundle,
  type PluginProfile,
} from "@app/pluginHost";

import { ninsorAgentHome as _piHome } from "../../../../../platform/agent/node/host/core/hostPaths";
import { type AgentHostState } from "../../../../../platform/agent/node/host/core/stateShape";

let ninsorAgentHome: () => string;
let state: AgentHostState;

export function installProfileBundles(deps: {
  ninsorAgentHome: () => string;
  state: AgentHostState;
}): void {
  if (deps.ninsorAgentHome) ninsorAgentHome = deps.ninsorAgentHome;
  if (deps.state) state = deps.state;
}
import { filterPublishedCoreBundle } from "../../providers/deepseek/cordisRuntime";
import { marketplaceArtifactPackagePaths as marketplaceArtifactPackagePathsImpl } from "./paths";

async function marketplaceBundles(): Promise<PluginBundle[]> {
  const bundles: PluginBundle[] = [];
  for (const packagePath of await marketplaceArtifactPackagePathsImpl(state.cwd)) {
    const packageJson = join(packagePath, "package.json");
    // A marketplace plugin may use the Claude plugin layout (plugin.json) and have
    // no package.json at all. Skip such plugins without failing agent init.
    if (!(await access(packageJson).then(() => true, () => false))) continue;
    try {
      const manifest = await readBundleManifest(packageJson, { importer: () => packageJson });
      bundles.push(await manifestToBundle(manifest, {
        scope: {
          dshHomePath: (sub: string) => join(ninsorAgentHome(), sub),
          process: { platform: process.platform, env: process.env },
        },
      }));
    } catch (error) {
      const message = String(error);
      if (message.includes("does not declare any of \"app.bundle\", \"dsh.bundle\"")) continue;
      if (message.includes("failed to parse") || message.includes("ENOENT")) continue;
      throw error;
    }
  }
  return bundles;
}

async function runtimeProfileBundle(profileBundle: PluginBundle): Promise<PluginProfile> {
  const bundle = filterPublishedCoreBundle(mergePluginBundles(profileBundle, ...await marketplaceBundles()));
  return {
    entries: [...bundle.entries],
    patches: [...(bundle.patches ?? [])],
  };
}

function mergePluginBundles(...bundles: readonly PluginBundle[]): PluginBundle {
  return {
    entries: bundles.flatMap((bundle) => bundle.entries.map((entry) => ({ ...entry }))),
    patches: bundles.flatMap((bundle) => bundle.patches ?? []),
  };
}

export {
  marketplaceBundles,
  runtimeProfileBundle,
  mergePluginBundles,
};
