/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerGuardedTool } from "../../common/toolSafety";

export function normalizeGithubRepoNwo(raw: string): string {
  const trimmed = raw.trim().replace(/\.git$/i, "");
  const ghMatch = /^https?:\/\/github\.com\/([^/\s]+\/[^/\s#?]+)/i.exec(trimmed);
  if (ghMatch) return ghMatch[1]!;
  if (/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(trimmed)) return trimmed;
  throw new Error(`Invalid GitHub repository '${raw}'. Expected 'owner/repo' or a github.com URL.`);
}

async function fetchJsonSafe(url: string, headers: Record<string, string>, signal?: AbortSignal): Promise<{ status: number; data: unknown }> {
  const res = await fetch(url, { headers, signal });
  const data = await res.json().catch(() => null);
  return { status: res.status, data };
}

export async function searchRemoteGithubRepo(
  repoInput: string,
  query: string,
  maxFiles = 8,
  signal?: AbortSignal,
): Promise<{ repo: string; source: "code_search" | "tree_scan"; matches: Array<{ path: string; url: string; snippet: string }> }> {
  const repo = normalizeGithubRepoNwo(repoInput);
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";
  const headers: Record<string, string> = {
    "User-Agent": "App-Workbench/1.0",
    Accept: "application/vnd.github.text-match+json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };

  // 1. Try GitHub Code Search API (works best when GITHUB_TOKEN / GH_TOKEN is available)
  const searchUrl = `https://api.github.com/search/code?q=${encodeURIComponent(`${query} repo:${repo}`)}&per_page=${Math.min(15, maxFiles)}`;
  const codeRes = await fetchJsonSafe(searchUrl, headers, signal).catch(() => ({ status: 0, data: null }));
  const codeData = codeRes.data as {
    items?: Array<{ path?: string; html_url?: string; text_matches?: Array<{ fragment?: string }> }>;
  } | null;

  if (codeRes.status === 200 && Array.isArray(codeData?.items)) {
    return {
      repo,
      source: "code_search",
      matches: codeData.items.slice(0, maxFiles).map((item) => ({
        path: String(item.path ?? ""),
        url: String(item.html_url ?? `https://github.com/${repo}/blob/HEAD/${item.path ?? ""}`),
        snippet: (item.text_matches ?? []).map((m) => m.fragment ?? "").filter(Boolean).join("\n...\n") || "(path/symbol match)",
      })),
    };
  }

  // 2. Unauthenticated fallback: fetch HEAD tree and scan matching paths / raw contents
  const treeRes = await fetchJsonSafe(`https://api.github.com/repos/${repo}/git/trees/HEAD?recursive=1`, headers, signal);
  const treeData = treeRes.data as { tree?: Array<{ path?: string; type?: string }> } | null;
  if (treeRes.status !== 200 || !Array.isArray(treeData?.tree)) {
    throw new Error(`GitHub API request failed for ${repo} (HTTP ${treeRes.status}).`);
  }

  const terms = query.toLowerCase().split(/\s+/).filter((t) => t.length > 1);
  const blobs = treeData.tree.filter((entry) => entry.type === "blob" && typeof entry.path === "string");
  const candidates = blobs
    .map((b) => {
      const p = b.path!.toLowerCase();
      let score = 0;
      for (const t of terms) {
        if (p.includes(t)) score += 3;
      }
      if (/\.(ts|tsx|js|jsx|py|rs|go|md|json)$/i.test(p)) score += 1;
      return { path: b.path!, score };
    })
    .filter((x) => x.score > 1 || terms.length === 0)
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .slice(0, Math.min(6, maxFiles));

  const matches: Array<{ path: string; url: string; snippet: string }> = [];
  await Promise.all(
    candidates.map(async (c) => {
      const rawUrl = `https://raw.githubusercontent.com/${repo}/HEAD/${c.path}`;
      const r = await fetch(rawUrl, { signal }).catch(() => null);
      if (!r || !r.ok) return;
      const text = await r.text().catch(() => "");
      if (!text) return;
      const idx = terms.map((t) => text.toLowerCase().indexOf(t)).find((pos) => pos >= 0) ?? 0;
      const start = Math.max(0, idx - 300);
      matches.push({
        path: c.path,
        url: `https://github.com/${repo}/blob/HEAD/${c.path}`,
        snippet: text.slice(start, start + 1400),
      });
    }),
  );

  return { repo, source: "tree_scan", matches };
}

export function registerGitRemoteSearchTools(ninsorAgent: ExtensionAPI): void {
  registerGuardedTool(ninsorAgent, {
    name: "githubRepo",
    label: "Search remote GitHub repository",
    description:
      "Search a remote GitHub repository (owner/repo or URL) for relevant code files and snippets without cloning locally.",
    access: "network",
    executionMode: "parallel",
    timeoutMs: 30_000,
    parameters: {
      type: "object",
      properties: {
        repo: { type: "string", description: "GitHub repository in 'owner/repo' format or GitHub URL" },
        query: { type: "string", description: "Keywords, symbols, or concepts to search for" },
        maxResults: { type: "number", description: "Max matching files to return (default 8)" },
      },
      required: ["repo", "query"],
    },
    execute: async (_id, params, signal) => {
      const repo = String(params.repo ?? "");
      const query = String(params.query ?? "").trim();
      if (!query) throw new Error("'query' is required.");
      const maxResults = Math.max(1, Math.min(15, Number(params.maxResults ?? 8)));
      const result = await searchRemoteGithubRepo(repo, query, maxResults, signal);
      const formatted = result.matches.length === 0
        ? `No matches found in ${result.repo} for "${query}".`
        : result.matches
            .map((m) => `### [${m.path}](${m.url})\n\`\`\`\n${m.snippet}\n\`\`\``)
            .join("\n\n");
      return {
        content: [{ type: "text", text: formatted }],
        details: { ok: true, repo: result.repo, source: result.source, count: result.matches.length },
      };
    },
  });
}
