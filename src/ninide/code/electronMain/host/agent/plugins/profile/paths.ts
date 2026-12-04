/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { resolve, join } from "node:path";
import {
  defaultNinIDEProfileHome,
  type NinIDEProfileOptions,
} from "@ninide/plugin-host";

import { discoverProfilePackageJsons } from "../../../workspace/profileArtifactResolution";

const OVERRIDE_PATCH_FILE = "cordis.patch.yml";

export function profilePatchPaths(
  profileOptions: NinIDEProfileOptions | null | undefined,
  piHome: () => string,
): string[] {
  const paths = new Set<string>();
  if (profileOptions) {
    const profileDir = profileOptions.profileDir
      ? resolve(profileOptions.profileDir)
      : join(
          profileOptions.home ?? defaultNinIDEProfileHome(),
          "profiles",
          profileOptions.profileName ?? "desktop",
        );
    paths.add(join(profileDir, profileOptions.profilePatchFile ?? "cordis.patch.yml"));
    paths.add(join(profileDir, "package.json"));
    paths.add(
      join(
        profileOptions.home ?? defaultNinIDEProfileHome(),
        profileOptions.homePatchFile ?? "cordis.patch.yml",
      ),
    );
  }
  paths.add(join(piHome(), OVERRIDE_PATCH_FILE));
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
  profileOptions: NinIDEProfileOptions | null | undefined,
  profilePackagePaths: readonly string[],
  piHome: () => string,
): string[] {
  const paths = new Set(profilePatchPaths(profileOptions, piHome));
  if (profileOptions) {
    const profileDir = profileOptions.profileDir
      ? resolve(profileOptions.profileDir)
      : join(
          profileOptions.home ?? defaultNinIDEProfileHome(),
          "profiles",
          profileOptions.profileName ?? "desktop",
        );
    paths.add(profileDir);
  }
  for (const packagePath of profilePackagePaths) paths.add(packagePath);
  return [...paths];
}

export async function marketplaceArtifactPackagePaths(cwd: string | null): Promise<string[]> {

  const { listPlugins } = await import("../../../piResources/marketplace");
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
