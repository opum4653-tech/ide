/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { load as loadHtml } from "cheerio";
import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { getAgentRuntimeConfig } from "../../agent/agentRuntimeConfig";
import { isFetchUrlAllowed } from "../../agent/agentRuntimePolicy";
import { registerGuardedTool } from "../common/toolSafety";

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

function unwrapDuckDuckGoRedirect(href: string): string {
  const clean = href.trim();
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
  const $ = loadHtml(html);
  $("a.result__a").each((_idx, el) => {
    if (out.length >= limit) return false;
    const anchor = $(el);
    const title = anchor.text().replace(/\s+/g, " ").trim();
    const rawHref = anchor.attr("href") ?? "";
    const url = unwrapDuckDuckGoRedirect(rawHref);
    if (!title || !url || url.includes("duckduckgo.com/y.js")) return;
    const container = anchor.closest(".result, .results_links, .web-result, div");
    const snippetEl = container.find(".result__snippet").first();
    const snippet = snippetEl.text().replace(/\s+/g, " ").trim();
    out.push({ title, snippet: snippet || title, url });
  });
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
  const $ = loadHtml(rawHtml);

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
        alt: (rawAlt ?? "").replace(/\s+/g, " ").trim().slice(0, 140),
      });
    } catch {
      // ignore invalid URLs
    }
  };

  $('meta[property="og:image"], meta[name="og:image"], meta[property="twitter:image"], meta[name="twitter:image"]').each((_idx, el) => {
    if (results.length >= limit) return false;
    pushCandidate($(el).attr("content"), "OpenGraph preview image");
  });

  $("img").each((_idx, el) => {
    if (results.length >= limit) return false;
    const img = $(el);
    pushCandidate(img.attr("src") ?? img.attr("data-src"), img.attr("alt"));
  });

  return results;
}

export default function appWebTools(config: WebToolsConfig = {}): ExtensionFactory {
  const timeoutMs = config.timeoutMs ?? 15_000;

  return (ninsorAgent: ExtensionAPI) => {
    registerGuardedTool(ninsorAgent, {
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
        const timeoutSignal = AbortSignal.timeout(timeoutMs);
        const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

        try {
          let results: WebSearchResultItem[] = [];
          try {
            const htmlUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
            const res = await fetch(htmlUrl, {
              signal: requestSignal,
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
            results = await fetchDuckDuckGoInstantFallback(query, limit, requestSignal);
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
        }
      },
    });

    registerGuardedTool(ninsorAgent, {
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
        const timeoutSignal = AbortSignal.timeout(timeoutMs);
        const requestSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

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

          const blocks: Array<{ type: "text"; text: string } | { type: "image"; data: string; mimeType: string }> = [];
          const summaryMeta: Array<{ url: string; ok: boolean; status?: number; contentType?: string }> = [];

          for (const urlStr of urlList) {
            if (!urlStr.startsWith("http://") && !urlStr.startsWith("https://")) {
              blocks.push({ type: "text", text: `Invalid URL skipped: ${urlStr}` });
              summaryMeta.push({ url: urlStr, ok: false });
              continue;
            }
            const isBlockedPrivateUrl = (candidate: string): boolean => {
              try {
                const parsed = new URL(candidate);
                const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
                const v4Mapped = host.match(/^::ffff:(.+)$/i)?.[1];
                const checkHost = v4Mapped ?? host;
                if (
                  checkHost === "localhost" ||
                  checkHost.endsWith(".localhost") ||
                  checkHost === "metadata.google.internal" ||
                  checkHost === "::1" ||
                  checkHost === "0.0.0.0" ||
                  /^0x[0-9a-f]+$/i.test(checkHost) ||
                  /^\d+$/.test(checkHost) ||
                  /^(?:127\.|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(checkHost) ||
                  /^fe80:/i.test(checkHost) ||
                  /^f[cd]/i.test(checkHost)
                ) {
                  return true;
                }
                return false;
              } catch {
                return true;
              }
            };
            if (!isFetchUrlAllowed(urlStr, runtimeCfg) || isBlockedPrivateUrl(urlStr)) {
              blocks.push({ type: "text", text: `web_fetch blocked URL outside Fetch Allowlist: ${urlStr}` });
              summaryMeta.push({ url: urlStr, ok: false });
              continue;
            }
            try {
              let res = await fetch(urlStr, {
                redirect: "manual",
                signal: requestSignal,
                headers: {
                  "User-Agent": "App-Workbench/1.0",
                  Accept: "text/html,application/xhtml+xml,application/json,text/plain,image/*;q=0.8,*/*;q=0.5",
                },
              });
              for (let hop = 0; hop < 5 && res.status >= 300 && res.status < 400; hop += 1) {
                const location = res.headers.get("location");
                if (!location) break;
                const nextUrl = new URL(location, res.url || urlStr).toString();
                if ((!nextUrl.startsWith("http://") && !nextUrl.startsWith("https://")) || !isFetchUrlAllowed(nextUrl, runtimeCfg) || isBlockedPrivateUrl(nextUrl)) {
                  throw new Error(`web_fetch blocked redirect target: ${nextUrl}`);
                }
                res = await fetch(nextUrl, {
                  redirect: "manual",
                  signal: requestSignal,
                  headers: {
                    "User-Agent": "App-Workbench/1.0",
                    Accept: "text/html,application/xhtml+xml,application/json,text/plain,image/*;q=0.8,*/*;q=0.5",
                  },
                });
              }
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
                const $ = loadHtml(rawText);
                $("style, script, noscript, template, svg").remove();
                $("p, div, li, h1, h2, h3, h4, h5, h6, tr, section, article, br").after("\n");
                cleanedText = $.text()
                  .replace(/[ \t]{2,}/g, " ")
                  .replace(/\n{3,}/g, "\n\n")
                  .trim();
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
      },
    });
  };
}
