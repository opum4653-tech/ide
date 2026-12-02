/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface ChangelogItem {
  title: string;
  description?: string;
}

export interface ChangelogRelease {
   
  version: string;
   
  date?: string;
   
  headline?: string;
  items: ChangelogItem[];
}

export interface ParseChangelogOptions {
   
  maxReleases?: number;
   
  maxItems?: number;
   
  maxTitleLength?: number;
  maxDescriptionLength?: number;
}

const RELEASE_RE = /^###\s+v?([0-9][0-9A-Za-z.\-+]*)\s*(?:\(([^)]*)\))?\s*(?:[—–-]{1,2}\s*(.*))?$/;
const SECTION_RE = /^####\s+(.*)$/;
const BULLET_RE = /^[-*]\s+(.+)$/;

function inlineText(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function clamp(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function splitItem(text: string): ChangelogItem {
  const parts =

    text.match(/^\*\*([^*]+)\*\*\s*(?:[:：—–-]\s*(.+))?$/) ??
    text.match(/^(.{4,60}?)\s+[—–]\s+(.+)$/) ??
    text.match(/^([^:：]{3,60})\s*[:：]\s+(.+)$/);
  if (!parts) return { title: stripTrailingPunctuation(text) };
  return {
    title: stripTrailingPunctuation(parts[1].trim()),
    description: parts[2] ? parts[2].trim() : undefined,
  };
}

function stripTrailingPunctuation(text: string): string {
  return text.replace(/[:：。]\s*$/, "").trim();
}

export function parseChangelog(
  markdown: string,
  options: ParseChangelogOptions = {},
): ChangelogRelease[] {
  const {
    maxReleases = 3,
    maxItems = 6,
    maxTitleLength = 88,
    maxDescriptionLength = 200,
  } = options;

  const releases: ChangelogRelease[] = [];
  let current: ChangelogRelease | null = null;

  for (const line of markdown.split(/\r?\n/)) {
    const release = line.match(RELEASE_RE);
    if (release) {
      current = {
        version: release[1],
        date: release[2] ? release[2].trim() : undefined,
        headline: release[3] ? inlineText(release[3]) || undefined : undefined,
        items: [],
      };
      releases.push(current);
      continue;
    }
    if (!current) continue;
     
    if (SECTION_RE.test(line)) continue;

    const bullet = line.match(BULLET_RE);
    if (!bullet) continue;
     
    if (/^[ \t]/.test(line)) continue;

    const raw = bullet[1].trim();
    if (!raw) continue;

    const { title, description } = splitItem(raw);
    current.items.push({
      title: clamp(inlineText(title), maxTitleLength),
      description: description ? clamp(inlineText(description), maxDescriptionLength) : undefined,
    });
  }

  return releases
    .map((release) => ({ ...release, items: release.items.slice(0, maxItems) }))
    .filter((release) => release.items.length > 0)
    .slice(0, maxReleases);
}
