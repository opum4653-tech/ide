/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { MarketplacePluginEntry, MarketplaceScanResult } from "@app/sharedTypes";

export interface MarketplaceEntry {
  source: MarketplaceScanResult;
  plugin: MarketplacePluginEntry;
}

export interface MarketplaceSection {
  id: string;
  title: string;
  preview: MarketplaceEntry[];
  items: MarketplaceEntry[];
}

const SECTION_PREVIEW_LIMIT = 4;

function entryKey(entry: MarketplaceEntry): string {
  return `${entry.source.sourceUrlOrPath}/${entry.plugin.relativePath}`;
}

function popularityScore(entry: MarketplaceEntry): number {
  const { plugin } = entry;
  let score = 0;
  if (plugin.installStatus === "installed") score += 4;
  if (plugin.iconUrl) score += 2;
  if (plugin.description && plugin.description.trim().length > 0) score += 1;
  if (plugin.skillCount > 0) score += 1;
  return score;
}

export function buildMarketplaceSections(
  sources: ReadonlyArray<MarketplaceScanResult>,
  allEntries: ReadonlyArray<MarketplaceEntry>,
): MarketplaceSection[] {
  if (allEntries.length === 0) return [];

  const sections: MarketplaceSection[] = [];
  const usedInPreview = new Set<string>();

  const popularSorted = [...allEntries].sort(
    (a, b) => popularityScore(b) - popularityScore(a),
  );
  const popularPreview = popularSorted.slice(0, SECTION_PREVIEW_LIMIT);
  for (const item of popularPreview) usedInPreview.add(entryKey(item));
  sections.push({
    id: "popular",
    title: "Popular",
    preview: popularPreview,
    items: popularSorted,
  });

  const nonEmptySources = sources.filter((src) => src.plugins.length > 0);
  if (nonEmptySources.length > 0) {
    const primarySource = nonEmptySources[0];
    const sourceItems = allEntries.filter(
      (entry) => entry.source.sourceUrlOrPath === primarySource.sourceUrlOrPath,
    );
    const sourceCandidates = sourceItems.filter((item) => !usedInPreview.has(entryKey(item)));
    const sourcePreview = (sourceCandidates.length > 0 ? sourceCandidates : sourceItems).slice(
      0,
      SECTION_PREVIEW_LIMIT,
    );
    if (sourcePreview.length > 0) {
      for (const item of sourcePreview) usedInPreview.add(entryKey(item));
      sections.push({
        id: `source:${primarySource.sourceUrlOrPath || primarySource.sourceName}`,
        title: `From ${primarySource.sourceName}`,
        preview: sourcePreview,
        items: sourceItems,
      });
    }
  }

  const remaining = allEntries.filter((item) => !usedInPreview.has(entryKey(item)));
  if (remaining.length > 0) {
    sections.push({
      id: "everyday",
      title: "Everyday tools",
      preview: remaining.slice(0, SECTION_PREVIEW_LIMIT),
      items: remaining,
    });
  }

  return sections;
}
