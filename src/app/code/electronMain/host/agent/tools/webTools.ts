/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { getAgentRuntimeConfig } from "../mainAgent/core/agentRuntimeConfig";
import { isFetchUrlAllowed } from "../mainAgent/core/agentRuntimePolicy";
import { registerGuardedTool } from "./toolSafety";

export interface WebToolsConfig {
  timeoutMs?: number;
}

interface DuckDuckGoTopic {
  Text?: string;
  FirstURL?: string;
}

export interface WebSearchResultItem {
  title: string;
  snippet: string;
  url?: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)));
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}

function unwrapDuckDuckGoRedirect(href: string): string {
  const clean = decodeHtmlEntities(href.trim());
  const normalized = clean.startsWith("//") ? `https:${clean}` : clean;
  try {
    const u = new URL(normalized, "https://duckduckgo.com");
    const uddg = u.searchParams.get("uddg");
    if (uddg) return uddg;
  } catch {
    // ignore malformed URL
  }
  return normalized;
}

export function parseDuckDuckGoHtmlResults(html: string, limit: number): WebSearchResultItem[] {
  const out: WebSearchResultItem[] = [];
  const blockRe = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>([\s\S]{0,1800}?)(?=<a[^>]*class="[^"]*result__a|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(html)) !== null && out.length < limit) {
    const rawHref = m[1] ?? "";
    const rawTitle = m[2] ?? "";
    const tail = m[3] ?? "";
    const title = stripTags(rawTitle);
    const url = unwrapDuckDuckGoRedirect(rawHref);
    if (!title || !url || url.includes("duckduckgo.com/y.js")) continue;
    const snipMatch = /class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i.exec(tail);
    const snippet = snipMatch ? stripTags(snipMatch[1] ?? "") : "";
    out.push({ title, snippet: snippet || title, url });
  }
  return out;
}

async function fetchDuckDuckGoInstantFallback(query: string, limit: number, signal: AbortSignal): Promise<WebSearchResultItem[]> {
  const searchUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=0`;
  const res = await fetch(searchUrl, {
    signal,
    headers: { "User-Agent": "App-Workbench/1.0", Accept: "application/json" },
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    Heading?: string;
    AbstractText?: string;
    AbstractURL?: string;
    RelatedTopics?: Array<DuckDuckGoTopic | { Topics?: DuckDuckGoTopic[] }>;
  };

  const results: WebSearchResultItem[] = [];
  if (data.Heading && data.AbstractText) {
    results.push({ title: data.Heading, snippet: data.AbstractText, url: data.AbstractURL });
  }
  if (Array.isArray(data.RelatedTopics)) {
    for (const item of data.RelatedTopics) {
      if (results.length >= limit) break;
      if ("Text" in item && item.Text) {
        results.push({ title: item.Text.slice(0, 80), snippet: item.Text, url: item.FirstURL });
      } else if ("Topics" in item && Array.isArray(item.Topics)) {
        for (const sub of item.Topics) {
          if (results.length >= limit) break;
          if (sub.Text) {
            results.push({ title: sub.Text.slice(0, 80), snippet: sub.Text, url: sub.FirstURL });
          }
        }
      }
    }
  }
  return results;
}

export function extractVerifiedHtmlImages(
  rawHtml: string,
  baseUrl: string,
  limit = 12,
): Array<{ url: string; alt: string }> {
  const seen = new Set<string>();
  const results: Array<{ url: string; alt: string }> = [];

  const pushCandidate = (rawSrc: string | undefined, rawAlt: string | undefined) => {
    if (!rawSrc || results.length >= limit) return;
    const trimmed = rawSrc.trim();
    if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("javascript:")) return;
    try {
      const resolved = new URL(trimmed, baseUrl);
      if (resolved.protocol !== "https:") return;
      const href = resolved.href;
      if (seen.has(href)) return;
      seen.add(href);
      results.push({
        url: href,
        alt: decodeHtmlEntities((rawAlt ?? "").trim()).replace(/\s+/g, " ").slice(0, 140),
      });
    } catch {
      // ignore invalid URLs
    }
  };

  const ogRe = /<meta\b[^>]*(?:property|name)\s*=\s*["'](?:og:image|twitter:image)["'][^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = ogRe.exec(rawHtml)) !== null && results.length < limit) {
    const tag = match[0];
    const contentMatch = /\bcontent\s*=\s*["']([^"']+)["']/i.exec(tag);
    pushCandidate(contentMatch?.[1], "OpenGraph preview image");
  }

  const imgRe = /<img\b[^>]*>/gi;
  while ((match = imgRe.exec(rawHtml)) !== null && results.length < limit) {
    const tag = match[0];
    const srcMatch =
      /\b(?:src|data-src)\s*=\s*["']([^"']+)["']/i.exec(tag) ??
      /\b(?:src|data-src)\s*=\s*([^\s>]+)/i.exec(tag);
    const altMatch = /\balt\s*=\s*["']([^"']*)["']/i.exec(tag);
    pushCandidate(srcMatch?.[1], altMatch?.[1]);
  }

  return results;
}

export default function appWebTools(config: WebToolsConfig = {}): ExtensionFactory {
  const timeoutMs = config.timeoutMs ?? 15_000;

  return (pi: ExtensionAPI) => {
    registerGuardedTool(pi, {
      name: "web_search",
      label: "Web search",
      description:
        "Search the live web and technical documentation for queries, libraries, APIs, CVEs, and error solutions. " +
        "Returns top organic search titles, snippets, and source URLs.",
      access: "network",
      executionMode: "parallel",
      timeoutMs,
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query or keywords" },
          limit: { type: "number", description: "Maximum number of results to return (default: 6)" },
        },
        required: ["query"],
      },
      execute: async (_toolCallId, params, signal) => {
        if (!getAgentRuntimeConfig().webSearchEnabled) {
          return {
            content: [{ type: "text", text: "web_search is disabled in Agents Settings (Context & Tools -> Web Search Tool)." }],
            details: { ok: false, blocked: true },
          };
        }
        const query = String(params.query ?? "").trim();
        if (!query) {
          return {
            content: [{ type: "text", text: "web_search requires a non-empty 'query' string." }],
            details: { count: 0, query: "" },
          };
        }
        const limit = Math.max(1, Math.min(15, Number(params.limit ?? 6)));

        const controller = new AbortController();
        const onAbort = () => controller.abort();
        if (signal) {
          if (signal.aborted) controller.abort();
          else signal.addEventListener("abort", onAbort, { once: true });
        }
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        try {
          let results: WebSearchResultItem[] = [];
          try {
            const htmlUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
            const res = await fetch(htmlUrl, {
              signal: controller.signal,
              headers: {
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
                Accept: "text/html,application/xhtml+xml",
                "Accept-Language": "en-US,en;q=0.9",
              },
            });
            if (res.ok) {
              const html = await res.text();
              results = parseDuckDuckGoHtmlResults(html, limit);
            }
          } catch {
            // Fall through to Instant Answer API fallback
          }

          if (results.length === 0) {
            results = await fetchDuckDuckGoInstantFallback(query, limit, controller.signal);
          }

          if (results.length === 0) {
            return {
              content: [{ type: "text", text: `No web search results found for '${query}'. Try refining search terms or fetching a specific documentation URL via web_fetch.` }],
              details: { count: 0, query },
            };
          }

          const formatted = results
            .map((r, i) => `${i + 1}. **${r.title}**\n   ${r.snippet}${r.url ? `\n   Source: ${r.url}` : ""}`)
            .join("\n\n");

          return {
            content: [{ type: "text", text: `### Search Results for "${query}":\n\n${formatted}` }],
            details: { count: results.length, query, results },
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return {
            content: [{ type: "text", text: `web_search error: ${message}` }],
            details: { ok: false, error: message },
          };
        } finally {
          clearTimeout(timer);
          if (signal) signal.removeEventListener("abort", onAbort);
        }
      },
    });

    registerGuardedTool(pi, {
      name: "web_fetch",
      label: "Fetch web content",
      description:
        "Fetch raw content, API data, images, or documentation from one or more HTTP/HTTPS URLs. " +
        "Supports batch urls[], optional query-focused chunk ranking, HTML-to-text cleanup, and image passthrough.",
      access: "network",
      executionMode: "parallel",
      timeoutMs,
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "Single HTTP or HTTPS URL to fetch" },
          urls: { type: "array", items: { type: "string" }, description: "Optional batch of HTTP/HTTPS URLs" },
          query: { type: "string", description: "Optional search query to rank and extract the most relevant sections" },
          maxLength: { type: "number", description: "Maximum text characters to return per URL (default: 12000)" },
        },
      },
      execute: async (_toolCallId, params, signal) => {
        const runtimeCfg = getAgentRuntimeConfig();
        if (!runtimeCfg.webFetchEnabled) {
          return {
            content: [{ type: "text", text: "web_fetch is disabled in Agents Settings (Context & Tools -> Web Fetch Tool)." }],
            details: { ok: false, blocked: true },
          };
        }
        const urlList = [
          ...(typeof params.url === "string" && params.url.trim() ? [params.url.trim()] : []),
          ...(Array.isArray(params.urls) ? params.urls.map((u) => String(u).trim()).filter(Boolean) : []),
        ].slice(0, 6);
        if (urlList.length === 0) {
          return {
            content: [{ type: "text", text: "web_fetch requires 'url' or 'urls' starting with http:// or https://" }],
            details: { ok: false },
          };
        }
        const queryStr = typeof params.query === "string" ? params.query.trim().toLowerCase() : "";
        const queryTerms = queryStr.split(/\s+/).filter((t) => t.length > 1);
        const maxLength = Math.max(500, Math.min(50_000, Number(params.maxLength ?? 12_000)));
        const controller = new AbortController();
        const onAbort = () => controller.abort();
        if (signal) {
          if (signal.aborted) controller.abort();
          else signal.addEventListener("abort", onAbort, { once: true });
        }
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        const rankByQuery = (text: string): string => {
          if (queryTerms.length === 0 || text.length <= maxLength) return text;
          const chunks = text.split(/\n{2,}/).filter((c) => c.trim().length > 0);
          if (chunks.length <= 3) return text;
          const scored = chunks.map((chunk, idx) => {
            const lower = chunk.toLowerCase();
            let score = 0;
            for (const term of queryTerms) {
              if (lower.includes(term)) score += 2 + Math.min(4, lower.split(term).length - 1);
            }
            return { idx, chunk, score };
          });
          scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
          const picked: Array<{ idx: number; chunk: string }> = [];
          let used = 0;
          for (const item of scored) {
            if (item.score === 0 && picked.length > 0) break;
            if (used + item.chunk.length + 2 > maxLength && picked.length > 0) continue;
            picked.push(item);
            used += item.chunk.length + 2;
          }
          picked.sort((a, b) => a.idx - b.idx);
          return picked.map((p) => p.chunk).join("\n\n");
        };

        try {
          const blocks: Array<{ type: "text"; text: string } | { type: "image"; data: string; mimeType: string }> = [];
          const summaryMeta: Array<{ url: string; ok: boolean; status?: number; contentType?: string }> = [];

          for (const urlStr of urlList) {
            if (!urlStr.startsWith("http://") && !urlStr.startsWith("https://")) {
              blocks.push({ type: "text", text: `Invalid URL skipped: ${urlStr}` });
              summaryMeta.push({ url: urlStr, ok: false });
              continue;
            }
            if (!isFetchUrlAllowed(urlStr, runtimeCfg)) {
              blocks.push({ type: "text", text: `web_fetch blocked URL outside Fetch Allowlist: ${urlStr}` });
              summaryMeta.push({ url: urlStr, ok: false });
              continue;
            }
            try {
              const res = await fetch(urlStr, {
                signal: controller.signal,
                headers: {
                  "User-Agent": "App-Workbench/1.0",
                  Accept: "text/html,application/xhtml+xml,application/json,text/plain,image/*;q=0.8,*/*;q=0.5",
                },
              });
              const contentType = res.headers.get("content-type") ?? "";
              if (!res.ok) {
                blocks.push({ type: "text", text: `Fetch failed (${urlStr}): HTTP ${res.status} ${res.statusText}` });
                summaryMeta.push({ url: urlStr, ok: false, status: res.status, contentType });
                continue;
              }
              if (/^image\/(?:png|jpeg|jpg|webp|gif)/i.test(contentType)) {
                const buf = Buffer.from(await res.arrayBuffer());
                if (buf.byteLength <= 8 * 1024 * 1024) {
                  blocks.push({ type: "text", text: `Fetched image from ${urlStr} (${contentType}, ${buf.byteLength} bytes)` });
                  blocks.push({ type: "image", data: buf.toString("base64"), mimeType: contentType.split(";")[0]!.trim() });
                  summaryMeta.push({ url: urlStr, ok: true, status: res.status, contentType });
                  continue;
                }
              }
              const rawText = await res.text();
              let cleanedText = rawText;
              let observedImages: Array<{ url: string; alt: string }> = [];
              if (contentType.includes("html") || rawText.includes("<html") || rawText.includes("<!DOCTYPE")) {
                observedImages = extractVerifiedHtmlImages(rawText, urlStr, 12);
                cleanedText = rawText
                  .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
                  .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
                  .replace(/<!--[\s\S]*?-->/g, "")
                  .replace(/<\/(?:p|div|li|h[1-6]|tr|section|article)>/gi, "\n\n")
                  .replace(/<[^>]+>/g, " ")
                  .replace(/[ \t]{2,}/g, " ")
                  .replace(/\n{3,}/g, "\n\n");
                cleanedText = decodeHtmlEntities(cleanedText).trim();
              }
              const ranked = rankByQuery(cleanedText);
              const truncated = ranked.length > maxLength;
              const imageSection =
                observedImages.length > 0
                  ? `\n\nObserved Images:\n${observedImages
                      .map((img) => `- ${img.alt ? `[${img.alt}] ` : ""}${img.url}`)
                      .join("\n")}`
                  : "";
              const finalContent =
                (truncated
                  ? ranked.slice(0, maxLength) + `\n\n... [Truncated ${ranked.length - maxLength} characters]`
                  : ranked) + imageSection;
              blocks.push({
                type: "text",
                text: urlList.length > 1 ? `### ${urlStr}\n\n${finalContent}` : finalContent,
              });
              summaryMeta.push({ url: urlStr, ok: true, status: res.status, contentType });
            } catch (innerErr) {
              const msg = innerErr instanceof Error ? innerErr.message : String(innerErr);
              blocks.push({ type: "text", text: `web_fetch error for ${urlStr}: ${msg}` });
              summaryMeta.push({ url: urlStr, ok: false });
            }
          }

          return {
            content: blocks,
            details: {
              ok: summaryMeta.some((s) => s.ok),
              url: urlList[0],
              urls: summaryMeta,
            },
          };
        } finally {
          clearTimeout(timer);
          if (signal) signal.removeEventListener("abort", onAbort);
        }
      },
    });
  };
}
