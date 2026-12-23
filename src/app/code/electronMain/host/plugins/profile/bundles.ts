/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { join } from "node:path";

import {
  manifestToBundle,
  readBundleManifest,
  type PluginBundle,
  type PluginProfile,
} from "@app/plugin-host";

import { piHome as _piHome } from "../../../../../../../packages/agents/main/src/core/hostPaths";
import { type AgentHostState } from "../../../../../../../packages/agents/main/src/core/stateShape";

let piHome: () => string;
let state: AgentHostState;

export function installProfileBundles(deps: {
  piHome: () => string;
  state: AgentHostState;
}): void {
  if (deps.piHome) piHome = deps.piHome;
  if (deps.state) state = deps.state;
}
import { filterPublishedCoreBundle } from "../../providers/deepseek/cordisRuntime";
import { marketplaceArtifactPackagePaths as marketplaceArtifactPackagePathsImpl } from "./paths";

async function marketplaceBundles(): Promise<PluginBundle[]> {
  const bundles: PluginBundle[] = [];
  for (const packagePath of await marketplaceArtifactPackagePathsImpl(state.cwd)) {
    const packageJson = join(packagePath, "package.json");
    try {
      const manifest = await readBundleManifest(packageJson, { importer: () => packageJson });
      bundles.push(await manifestToBundle(manifest, {
        scope: {
          dshHomePath: (sub: string) => join(piHome(), sub),
          process: { platform: process.platform, env: process.env },
        },
      }));
    } catch (error) {
      if (String(error).includes("does not declare any of \"app.bundle\", \"dsh.bundle\"")) continue;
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
