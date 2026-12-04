/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";
import { getAgentRuntimeConfig } from "../hostModules/core/agentRuntimeConfig";
import { isFetchUrlAllowed } from "../hostModules/core/agentRuntimePolicy";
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
    headers: { "User-Agent": "NinIDE-Workbench/1.0", Accept: "application/json" },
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

export default function ninIDEWebTools(config: WebToolsConfig = {}): ExtensionFactory {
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
        "Fetch raw content, API data, or documentation from an HTTP/HTTPS URL. " +
        "Converts HTML to clean readable text, strips script/style tags, and truncates cleanly.",
      access: "network",
      executionMode: "parallel",
      timeoutMs,
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "The full http or https URL to fetch" },
          maxLength: { type: "number", description: "Maximum text characters to return (default: 12000)" },
        },
        required: ["url"],
      },
      execute: async (_toolCallId, params, signal) => {
        const runtimeCfg = getAgentRuntimeConfig();
        if (!runtimeCfg.webFetchEnabled) {
          return {
            content: [{ type: "text", text: "web_fetch is disabled in Agents Settings (Context & Tools -> Web Fetch Tool)." }],
            details: { ok: false, blocked: true },
          };
        }
        const urlStr = String(params.url ?? "").trim();
        if (!urlStr.startsWith("http://") && !urlStr.startsWith("https://")) {
          return {
            content: [{ type: "text", text: "web_fetch requires a valid URL starting with http:// or https://" }],
            details: { ok: false },
          };
        }
        if (!isFetchUrlAllowed(urlStr, runtimeCfg)) {
          return {
            content: [{ type: "text", text: `web_fetch blocked URL outside configured Fetch Allowlist: ${urlStr}` }],
            details: { ok: false, blocked: true, url: urlStr },
          };
        }
        const maxLength = Math.max(500, Math.min(50_000, Number(params.maxLength ?? 12_000)));
        const controller = new AbortController();
        const onAbort = () => controller.abort();
        if (signal) {
          if (signal.aborted) controller.abort();
          else signal.addEventListener("abort", onAbort, { once: true });
        }
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        try {
          const res = await fetch(urlStr, {
            signal: controller.signal,
            headers: {
              "User-Agent": "NinIDE-Workbench/1.0",
              Accept: "text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.8",
            },
          });

          if (!res.ok) {
            return {
              content: [{ type: "text", text: `Fetch failed with HTTP status ${res.status} ${res.statusText}` }],
              details: { ok: false, status: res.status },
            };
          }

          const rawText = await res.text();
          const contentType = res.headers.get("content-type") ?? "";
          let cleanedText = rawText;
          if (contentType.includes("html") || rawText.includes("<html") || rawText.includes("<!DOCTYPE")) {
            cleanedText = rawText
              .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
              .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
              .replace(/<!--[\s\S]*?-->/g, "")
              .replace(/<[^>]+>/g, " ")
              .replace(/\s{2,}/g, " ")
              .replace(/\n\s*\n/g, "\n\n");
            cleanedText = decodeHtmlEntities(cleanedText).trim();
          }

          const truncated = cleanedText.length > maxLength;
          const finalContent = truncated
            ? cleanedText.slice(0, maxLength) + `\n\n... [Truncated ${cleanedText.length - maxLength} characters]`
            : cleanedText;

          return {
            content: [{ type: "text", text: finalContent }],
            details: {
              ok: true,
              url: urlStr,
              length: finalContent.length,
              truncated,
              contentType,
            },
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return {
            content: [{ type: "text", text: `web_fetch error for ${urlStr}: ${message}` }],
            details: { ok: false, error: message },
          };
        } finally {
          clearTimeout(timer);
          if (signal) signal.removeEventListener("abort", onAbort);
        }
      },
    });
  };
}
