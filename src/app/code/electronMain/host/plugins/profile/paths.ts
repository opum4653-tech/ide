/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve, join } from "node:path";
import {
  defaultAppProfileHome,
  type AppProfileOptions,
} from "@app/pluginHost";

import { discoverProfilePackageJsons } from "../../workspace/profileArtifactResolution";

const OVERRIDE_PATCH_FILE = "cordis.patch.yml";

export function profilePatchPaths(
  profileOptions: AppProfileOptions | null | undefined,
  ninsorAgentHome: () => string,
): string[] {
  const paths = new Set<string>();
  if (profileOptions) {
    const profileDir = profileOptions.profileDir
      ? resolve(profileOptions.profileDir)
      : join(
          profileOptions.home ?? defaultAppProfileHome(),
          "profiles",
          profileOptions.profileName ?? "desktop",
        );
    paths.add(join(profileDir, profileOptions.profilePatchFile ?? "cordis.patch.yml"));
    paths.add(join(profileDir, "package.json"));
    paths.add(
      join(
        profileOptions.home ?? defaultAppProfileHome(),
        profileOptions.homePatchFile ?? "cordis.patch.yml",
      ),
    );
  }
  paths.add(join(ninsorAgentHome(), OVERRIDE_PATCH_FILE));
  return [...paths];
}

export function packageRootForLoaderSpecifier(
  specifier: string,
  packageNames: Iterable<string>,
): string | undefined {
  for (const packageName of packageNames) {
    if (specifier === packageName || specifier.startsWith(`${packageName}/`)) return packageName;
  }
  return undefined;
}

export function profileResourceWatchPaths(
  profileOptions: AppProfileOptions | null | undefined,
  profilePackagePaths: readonly string[],
  ninsorAgentHome: () => string,
): string[] {
  const paths = new Set(profilePatchPaths(profileOptions, ninsorAgentHome));
  if (profileOptions) {
    const profileDir = profileOptions.profileDir
      ? resolve(profileOptions.profileDir)
      : join(
          profileOptions.home ?? defaultAppProfileHome(),
          "profiles",
          profileOptions.profileName ?? "desktop",
        );
    paths.add(profileDir);
  }
  for (const packagePath of profilePackagePaths) paths.add(packagePath);
  return [...paths];
}

export async function marketplaceArtifactPackagePaths(cwd: string | null): Promise<string[]> {

  const { listPlugins } = await import("../../ninsorAgentResources/marketplace");
  const plugins = await listPlugins(cwd);
  return plugins.filter((plugin) => plugin.enabled).map((plugin) => plugin.root);
}

export async function artifactPackagePaths(
  profilePackagePaths: readonly string[],
  cwd: string | null,
): Promise<string[]> {
  return [...new Set([...profilePackagePaths, ...(await marketplaceArtifactPackagePaths(cwd))])];
}

export async function artifactPackageJsonByName(
  profilePackagePaths: readonly string[],
  cwd: string | null,
): Promise<Map<string, string>> {
  return discoverProfilePackageJsons(await artifactPackagePaths(profilePackagePaths, cwd));
}
