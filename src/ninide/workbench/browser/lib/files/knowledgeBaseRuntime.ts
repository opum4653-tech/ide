/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@ninide/nls";
import { invoke } from "@ninide/platform/electron-api";
import { createElectronDirectoryReader } from "@/lib/files/electronKbReader";
import { createLocalKbProvider } from "@ninide/files-kb";
import { registerKbProvider, searchKb, unregisterKbProvider, type KbEntry } from "@ninide/files-kb";

let loadedRootsKey = "";
let loadedProviderIds: string[] = [];

export async function ensureStoredLocalKnowledgeProviders(): Promise<void> {
  let storedRoots: unknown;
  try {
    storedRoots = await invoke<unknown>("knowledge-sources:list");
  } catch {
    return;
  }
  if (!Array.isArray(storedRoots)) return;
  const roots = storedRoots.filter((root): root is string => typeof root === "string" && root.trim().length > 0);
  const nextKey = roots.join("\u0000");
  if (nextKey === loadedRootsKey) return;
  for (const providerId of loadedProviderIds) unregisterKbProvider(providerId);
  const reader = createElectronDirectoryReader();
  loadedProviderIds = roots.map((root, index) => index === 0 ? "local" : `local:${encodeURIComponent(root)}`);
  roots.forEach((root, index) => {
    registerKbProvider(createLocalKbProvider(root, reader, {
      providerId: loadedProviderIds[index],
      label: localize("kb.localFolder", "Local Folder"),
    }));
  });
  loadedRootsKey = nextKey;
}

export async function searchStoredKnowledge(query: string): Promise<KbEntry[]> {
  await ensureStoredLocalKnowledgeProviders();
  return searchKb(query);
}
