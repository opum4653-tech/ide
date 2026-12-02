/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";

export interface WebToolsConfig {
  timeoutMs?: number;
}

interface DuckDuckGoTopic {
  Text?: string;
  FirstURL?: string;
}

export default function ninIDEWebTools(config: WebToolsConfig = {}): ExtensionFactory {
  const timeoutMs = config.timeoutMs ?? 15000;

  return (pi: ExtensionAPI) => {
    const api = pi as unknown as {
      registerTool?: (def: unknown) => void;
    };
    if (typeof api.registerTool !== "function") return;

    // Tool 1: web_search
    api.registerTool({
      name: "web_search",
      label: "Web search",
      description:
        "Search the web and online documentation for technical queries, libraries, APIs, and error solutions. " +
        "Returns top search summaries, headings, and related topic links.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Search query or keywords" },
          limit: { type: "number", description: "Maximum number of results to return (default: 5)" },
        },
        required: ["query"],
      },
      execute: async (_toolCallId: string, params: unknown) => {
        const input = (params ?? {}) as { query?: unknown; limit?: unknown };
        const query = String(input.query ?? "").trim();
        if (!query) {
          return {
            content: [{ type: "text" as const, text: "web_search requires a non-empty 'query' string." }],
            details: { count: 0, query: "" },
          };
        }
        const limit = Math.max(1, Math.min(15, Number(input.limit ?? 5)));

        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), timeoutMs);

          const searchUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=0`;
          const res = await fetch(searchUrl, {
            signal: controller.signal,
            headers: {
              "User-Agent": "NinIDE-Workbench/1.0",
              Accept: "application/json",
            },
          });
          clearTimeout(timer);

          if (!res.ok) {
            return {
              content: [{ type: "text" as const, text: `Search request failed with status HTTP ${res.status}` }],
              details: { ok: false, status: res.status },
            };
          }

          const data = (await res.json()) as {
            Heading?: string;
            AbstractText?: string;
            AbstractURL?: string;
            RelatedTopics?: Array<DuckDuckGoTopic | { Topics?: DuckDuckGoTopic[] }>;
          };

          const results: Array<{ title: string; snippet: string; url?: string }> = [];

          if (data.Heading && data.AbstractText) {
            results.push({
              title: data.Heading,
              snippet: data.AbstractText,
              url: data.AbstractURL,
            });
          }

          if (Array.isArray(data.RelatedTopics)) {
            for (const item of data.RelatedTopics) {
              if (results.length >= limit) break;
              if ("Text" in item && item.Text) {
                results.push({
                  title: item.Text.slice(0, 80),
                  snippet: item.Text,
                  url: item.FirstURL,
                });
              } else if ("Topics" in item && Array.isArray(item.Topics)) {
                for (const sub of item.Topics) {
                  if (results.length >= limit) break;
                  if (sub.Text) {
                    results.push({
                      title: sub.Text.slice(0, 80),
                      snippet: sub.Text,
                      url: sub.FirstURL,
                    });
                  }
                }
              }
            }
          }

          if (results.length === 0) {
            return {
              content: [{ type: "text" as const, text: `No instant results found for '${query}'. Try refining terms.` }],
              details: { count: 0, query },
            };
          }

          const formatted = results
            .map((r, i) => `${i + 1}. **${r.title}**\n   ${r.snippet}${r.url ? `\n   Source: ${r.url}` : ""}`)
            .join("\n\n");

          return {
            content: [{ type: "text" as const, text: `### Search Results for "${query}":\n\n${formatted}` }],
            details: { count: results.length, query },
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return {
            content: [{ type: "text" as const, text: `web_search error: ${message}` }],
            details: { ok: false, error: message },
          };
        }
      },
    });

    // Tool 2: web_fetch
    api.registerTool({
      name: "web_fetch",
      label: "Fetch web content",
      description:
        "Fetch raw content, API data, or documentation from an HTTP/HTTPS URL. " +
        "Converts HTML to clean readable text, strips script/style tags, and truncates to safe token size.",
      parameters: {
        type: "object",
        properties: {
          url: { type: "string", description: "The full http or https URL to fetch" },
          maxLength: { type: "number", description: "Maximum text characters to return (default: 10000)" },
        },
        required: ["url"],
      },
      execute: async (_toolCallId: string, params: unknown) => {
        const input = (params ?? {}) as { url?: unknown; maxLength?: unknown };
        const urlStr = String(input.url ?? "").trim();
        if (!urlStr.startsWith("http://") && !urlStr.startsWith("https://")) {
          return {
            content: [{ type: "text" as const, text: "web_fetch requires a valid URL starting with http:// or https://" }],
            details: { ok: false },
          };
        }
        const maxLength = Math.max(500, Math.min(50000, Number(input.maxLength ?? 10000)));

        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), timeoutMs);

          const res = await fetch(urlStr, {
            signal: controller.signal,
            headers: {
              "User-Agent": "NinIDE-Workbench/1.0",
              Accept: "text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.8",
            },
          });
          clearTimeout(timer);

          if (!res.ok) {
            return {
              content: [{ type: "text" as const, text: `Fetch failed with HTTP status ${res.status} ${res.statusText}` }],
              details: { ok: false, status: res.status },
            };
          }

          const rawText = await res.text();
          const contentType = res.headers.get("content-type") ?? "";

          let cleanedText = rawText;
          if (contentType.includes("html") || rawText.includes("<html") || rawText.includes("<!DOCTYPE")) {
            // Strip styles, scripts, comments, and html tags
            cleanedText = rawText
              .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
              .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
              .replace(/<!--[\s\S]*?-->/g, "")
              .replace(/<[^>]+>/g, " ")
              .replace(/&nbsp;/g, " ")
              .replace(/&amp;/g, "&")
              .replace(/&lt;/g, "<")
              .replace(/&gt;/g, ">")
              .replace(/&quot;/g, '"')
              .replace(/\s{2,}/g, " ")
              .replace(/\n\s*\n/g, "\n\n")
              .trim();
          }

          const truncated = cleanedText.length > maxLength;
          const finalContent = truncated
            ? cleanedText.slice(0, maxLength) + `\n\n... [Truncated ${cleanedText.length - maxLength} characters]`
            : cleanedText;

          return {
            content: [{ type: "text" as const, text: finalContent }],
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
            content: [{ type: "text" as const, text: `web_fetch error for ${urlStr}: ${message}` }],
            details: { ok: false, error: message },
          };
        }
      },
    });
  };
}
