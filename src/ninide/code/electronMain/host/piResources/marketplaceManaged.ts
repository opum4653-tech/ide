/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cp, lstat, mkdir, mkdtemp, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { execFile as defaultExecFile } from "node:child_process";
import { join, resolve } from "node:path";
import {
  ensureNinIDEProfile,
  readNinIDEProfile,
  updateProfileExtensions,
} from "@ninide/plugin-host";
import { verifyMarketplacePackage } from "./marketplaceTrust";
import { agentHome, agentRoot, readJson, within, writeJson } from "./shared";

const MARKETPLACE_MANAGED_FILE = ".ninide-marketplace-managed.json";
const MARKETPLACE_INDEX_FILE = "marketplace-installed.json";
const REMOTE_DOWNLOAD_TIMEOUT_MS = 12_000;

interface ManagedMarketplaceIndex {
  version: 1;
  plugins: Record<string, { path: string; source: string; installedAt: string }>;
}

async function findCompatibilityAdapterForPackageName(pluginName: string) {
  const mod = await import("../pi/piExtensions");
  return mod.findCompatibilityAdapterForPackageName(pluginName);
}

async function readManagedIndex(): Promise<ManagedMarketplaceIndex> {
  return readJson<ManagedMarketplaceIndex>(join(agentRoot(), MARKETPLACE_INDEX_FILE), { version: 1, plugins: {} });
}

async function writeManagedIndex(index: ManagedMarketplaceIndex): Promise<void> {
  await writeJson(join(agentRoot(), MARKETPLACE_INDEX_FILE), index, 0o600);
}

export async function installManagedPackage(sourceRoot: string, targetRoot: string, remote: boolean): Promise<void> {
  const pluginsRoot = join(agentRoot(), "plugins");
  await stat(pluginsRoot).catch(async () => { await mkdir(pluginsRoot, { recursive: true }); });
  const targetParent = await realpath(pluginsRoot);
  const target = within(targetParent, targetRoot);
  const targetInfo = await lstat(target).catch(() => undefined);
  if (targetInfo?.isSymbolicLink()) throw new Error("refusing to replace symlinked marketplace target");
  const staging = await mkdtemp(join(targetParent, ".ninide-marketplace-staging-"));
  const stagedPackage = join(staging, "package");
  const backup = `${target}.ninide-backup-${process.pid}-${Date.now()}`;
  let movedOld = false;
  let installedNew = false;
  try {
    await cp(sourceRoot, stagedPackage, { recursive: true, force: false, errorOnExist: true });
    const verification = await verifyMarketplacePackage(stagedPackage, remote);
    if (!verification.verified) throw new Error(`marketplace package rejected: ${verification.reason}`);
    await writeJson(join(stagedPackage, MARKETPLACE_MANAGED_FILE), {
      version: 1,
      source: "marketplace",
      keyId: verification.keyId ?? null,
    });
    if (targetInfo) { await rename(target, backup); movedOld = true; }
    await rename(stagedPackage, target);
    installedNew = true;
    const index = await readManagedIndex();
    index.plugins[resolve(target)] = { path: resolve(target), source: "marketplace", installedAt: new Date().toISOString() };
    try {
      await writeManagedIndex(index);
    } catch (error) {
      await rm(target, { recursive: true, force: true }).catch(() => undefined);
      if (movedOld) await rename(backup, target).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    if (installedNew) await rm(target, { recursive: true, force: true }).catch(() => undefined);
    if (movedOld) await rename(backup, target).catch(() => undefined);
    throw error;
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    if (movedOld && await lstat(backup).then(() => true).catch(() => false)) {
      await rm(backup, { recursive: true, force: true });
    }
  }
}

export async function removeManagedPackage(targetRoot: string): Promise<boolean> {
  const pluginsRoot = await realpath(join(agentRoot(), "plugins"));
  const target = within(pluginsRoot, targetRoot);
  const info = await lstat(target).catch(() => undefined);
  if (!info) return false;
  if (info.isSymbolicLink() || !info.isDirectory()) throw new Error("refusing to remove unmanaged marketplace target");
  const marker = join(target, MARKETPLACE_MANAGED_FILE);
  const markerInfo = await lstat(marker).catch(() => undefined);
  if (!markerInfo?.isFile() || markerInfo.isSymbolicLink()) throw new Error("marketplace target is not managed by NinIDE");
  const index = await readManagedIndex();
  delete index.plugins[resolve(target)];
  await writeManagedIndex(index);
  await rm(target, { recursive: true, force: false });
  return true;
}

export async function syncProfileExtension(
  pluginName: string,
  present: boolean,
): Promise<{ synced: boolean; capability?: string; owner?: string }> {
  try {
    const adapter = await findCompatibilityAdapterForPackageName(pluginName);
    if (!adapter) return { synced: false };

    const ensured = await ensureNinIDEProfile({ home: agentHome(), profileName: "desktop" });
    const profile = await readNinIDEProfile({ profileDir: ensured.dir });
    await updateProfileExtensions(
      profile,
      { id: pluginName, source: pluginName, enabled: true, passthrough: present },
      present,
    );
    return { synced: true, capability: adapter.capability, owner: adapter.owner };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.warn(`[marketplace] syncProfileExtension(${pluginName}, present=${present}) failed: ${message}`);
    return { synced: false };
  }
}

export async function downloadAndExtractTarball(
  tarballUrl: string,
  fetchImpl: typeof fetch = fetch,
  execImpl: typeof defaultExecFile = defaultExecFile,
): Promise<string> {
  const response = await fetchImpl(tarballUrl, {
    signal: AbortSignal.timeout(REMOTE_DOWNLOAD_TIMEOUT_MS),
    headers: { "user-agent": "ninide-marketplace/1.0" },
  });
  if (!response.ok) throw new Error(`tarball responded with HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  const tmpRoot = await mkdtemp(join(tmpdir(), "ninide-mkt-"));
  const tarPath = join(tmpRoot, "package.tgz");
  await writeFile(tarPath, buffer);

  const extracted = join(tmpRoot, "package");
  await new Promise<void>((resolveExt, rejectExt) => {
    execImpl("tar", ["-xzf", tarPath, "-C", tmpRoot], (error) => {
      if (error) rejectExt(error); else resolveExt();
    });
  });
  return extracted;
}
