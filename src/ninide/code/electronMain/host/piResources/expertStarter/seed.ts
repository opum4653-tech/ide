/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdir, readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { agentRoot, readJson, writeJson, writeTextAtomic } from "../shared";
import {
  STARTER_CATEGORIES,
  STARTER_EXPERTS,
  starterAgentMarkdown,
  starterManifest,
  starterMemberMarkdown,
  starterScenesManifest,
  type StarterExpert,
} from "./catalog";

export const STARTER_SEED_VERSION = 1;

export const STARTER_PLUGIN_PREFIX = "starter-";

interface SeedMarker {
  version: number;
  seededAt: string;
}

export function starterExpertsRoot(): string {
  return join(agentRoot(), "experts");
}

function isStarterPlugin(plugin: unknown): boolean {
  return typeof plugin === "string" && plugin.startsWith(STARTER_PLUGIN_PREFIX);
}

async function fileExists(file: string): Promise<boolean> {
  try {
    await readFile(file, "utf8");
    return true;
  } catch {
    return false;
  }
}

function pluginManifest(e: StarterExpert): Record<string, unknown> {
  return {
    name: e.plugin,
    displayName: e.title,
    profession: e.title,
    author: e.author,
    description: e.desc,
    agentName: e.agent,
    version: "1.0.0",
  };
}

function mergeExperts(existing: unknown, fresh: unknown[]): unknown[] {
  const kept = Array.isArray(existing)
    ? existing.filter((value) => {
        if (!value || typeof value !== "object") return false;
        return !isStarterPlugin((value as Record<string, unknown>).plugin);
      })
    : [];
  return [...kept, ...fresh];
}

function mergeCategories(existing: unknown): unknown[] {
  const kept = Array.isArray(existing)
    ? existing.filter((value) => {
        if (!value || typeof value !== "object") return false;
        const id = (value as Record<string, unknown>).id;
        return typeof id !== "string" || !id.startsWith(STARTER_PLUGIN_PREFIX);
      })
    : [];
  const existingIds = new Set(
    kept.flatMap((value) => {
      const id = value && typeof value === "object" ? (value as Record<string, unknown>).id : undefined;
      return typeof id === "string" ? [id] : [];
    }),
  );
  for (const category of STARTER_CATEGORIES) {
    if (!existingIds.has(category.id)) {
      kept.push({ id: category.id, name: { zh: category.zh, en: category.en } });
    }
  }
  return kept;
}

function mergeScenes(existing: unknown, fresh: unknown[]): unknown[] {
  const kept = Array.isArray(existing)
    ? existing.filter((value) => {
        if (!value || typeof value !== "object") return false;
        const id = (value as Record<string, unknown>).id;
        return typeof id === "string" ? !id.startsWith(STARTER_PLUGIN_PREFIX) : true;
      })
    : [];
  return [...kept, ...fresh];
}

export async function ensureStarterExperts(root: string = starterExpertsRoot()): Promise<string> {
  const base = resolve(root);
  const markerPath = join(base, "_meta", ".starter-seed.json");
  const marker = await readJson<SeedMarker>(markerPath, { version: -1, seededAt: "" });
  if (marker.version === STARTER_SEED_VERSION) return base;

  await mkdir(join(base, "_meta"), { recursive: true });

  for (const e of STARTER_EXPERTS) {
    const pluginDir = join(base, e.plugin);
    const agentsDir = join(pluginDir, "agents");
     
    const leadFile = join(agentsDir, `${e.agent}.md`);
    if (!(await fileExists(leadFile))) {
      await mkdir(agentsDir, { recursive: true });
      await writeTextAtomic(leadFile, starterAgentMarkdown(e));
    }

    if (e.members) {
      for (const member of e.members) {
        const memberFile = join(agentsDir, `${member.id}.md`);
        if (await fileExists(memberFile)) continue;
        await mkdir(dirname(memberFile), { recursive: true });
        await writeTextAtomic(memberFile, starterMemberMarkdown(e, member));
      }
    }
    const manifestPath = join(pluginDir, ".ninide-plugin", "plugin.json");
    await mkdir(dirname(manifestPath), { recursive: true });
    await writeJson(manifestPath, pluginManifest(e), 0o600);

    const ailyPath = join(pluginDir, ".aily-plugin", "plugin.json");
    await mkdir(dirname(ailyPath), { recursive: true });
    await writeJson(ailyPath, pluginManifest(e), 0o600);
  }

  const centerPath = join(base, "_meta", "_expert_center.json");
  const center = await readJson<Record<string, unknown>>(centerPath, {});
  await writeJson(centerPath, {
    ...center,
    categories: mergeCategories(center.categories),
    experts: mergeExperts(center.experts, (starterManifest().experts ?? []) as unknown[]),
  }, 0o600);

  const scenesPath = join(base, "_meta", "featuredScenes.json");
  const scenes = await readJson<Record<string, unknown>>(scenesPath, {});
  await writeJson(scenesPath, {
    ...scenes,
    scenes: mergeScenes(scenes.scenes, (starterScenesManifest().scenes ?? []) as unknown[]),
  }, 0o600);

  await writeJson(markerPath, { version: STARTER_SEED_VERSION, seededAt: new Date().toISOString() }, 0o600);
  return base;
}

export async function tryEnsureStarterExperts(): Promise<void> {
  try {
    await ensureStarterExperts();
  } catch {
     
  }
}
