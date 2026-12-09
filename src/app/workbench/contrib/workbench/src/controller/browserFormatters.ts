/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { product } from "@app/product";
import type {
  BrowserConsoleLogEntry,
  BrowserEmulationState,
  BrowserInspectedElement,
  BrowserNetworkLogEntry,
  BrowserProjectReviewAudit,
} from "./browserController";

export function buildFetchSnippet(req: BrowserNetworkLogEntry): string {
  const headerEntries = Object.entries(req.requestHeaders ?? {}).filter(([k]) => !k.startsWith(":"));
  const headerObj = Object.fromEntries(headerEntries);
  return [
    `await fetch(${JSON.stringify(req.url)}, {`,
    `  method: ${JSON.stringify(req.method || "GET")},`,
    ...(headerEntries.length > 0 ? [`  headers: ${JSON.stringify(headerObj, null, 2).replace(/\n/g, "\n  ")},`] : []),
    `});`,
  ].join("\n");
}

export function buildCurlSnippet(req: BrowserNetworkLogEntry): string {
  const parts = [`curl -X ${JSON.stringify(req.method || "GET")} ${JSON.stringify(req.url)}`];
  for (const [k, v] of Object.entries(req.requestHeaders ?? {})) {
    if (k.startsWith(":")) continue;
    parts.push(`  -H ${JSON.stringify(`${k}: ${v}`)}`);
  }
  return parts.join(" \\\n");
}

export function buildClientHarJson(tabUrl: string, entries: readonly BrowserNetworkLogEntry[]): string {
  const har = {
    log: {
      version: "1.2",
      creator: { name: `${product.nameShort} Chromium Browser`, version: "1.0" },
      pages: [
        {
          startedDateTime: entries[0]?.timestamp ?? new Date().toISOString(),
          id: "page_1",
          title: tabUrl || "about:blank",
        },
      ],
      entries: entries.map((e) => ({
        pageref: "page_1",
        startedDateTime: e.timestamp,
        time: e.durationMs ?? 0,
        request: {
          method: e.method,
          url: e.url,
          httpVersion: "HTTP/1.1",
          headers: Object.entries(e.requestHeaders ?? {}).map(([name, value]) => ({ name, value })),
          queryString: [],
          headersSize: -1,
          bodySize: -1,
        },
        response: {
          status: e.status ?? 0,
          statusText: e.statusText ?? (e.failedReason || ""),
          httpVersion: "HTTP/1.1",
          headers: Object.entries(e.responseHeaders ?? {}).map(([name, value]) => ({ name, value })),
          content: {
            size: e.encodedDataLength ?? 0,
            mimeType: e.mimeType ?? "application/octet-stream",
          },
          headersSize: -1,
          bodySize: e.encodedDataLength ?? -1,
        },
        cache: {},
        timings: { wait: e.durationMs ?? 0, receive: 0 },
      })),
    },
  };
  return JSON.stringify(har, null, 2);
}

export function formatElementForAi(element: BrowserInspectedElement, url: string): string {
  const styles = Object.entries(element.computedStyle)
    .slice(0, 12)
    .map(([k, v]) => `  ${k}: ${v};`)
    .join("\n");
  return [
    `[Browser Inspected Element on ${url || "about:blank"}]`,
    `Tag: <${element.tagName}> | Selector: \`${element.selector}\``,
    `Box: ${element.bounds.width}x${element.bounds.height} at (${element.bounds.x}, ${element.bounds.y})${element.boxModel ? ` | Padding: ${element.boxModel.padding} | Margin: ${element.boxModel.margin}` : ""}`,
    ...(element.textExcerpt ? [`Text: ${element.textExcerpt.slice(0, 180)}`] : []),
    ...(styles ? [`Computed CSS:\n${styles}`] : []),
    `HTML:\n${element.outerHtml.slice(0, 600)}`,
  ].join("\n");
}

export function formatBrowserContextForAiReport(opts: {
  url: string;
  logs: readonly BrowserConsoleLogEntry[];
  network?: readonly BrowserNetworkLogEntry[];
  emulation?: BrowserEmulationState;
  inspectedElement?: BrowserInspectedElement | null;
  audit?: BrowserProjectReviewAudit | null;
}): string {
  const lines: string[] = [`[Browser Context: ${opts.url || "about:blank"}]`];
  if (opts.emulation && (opts.emulation.width > 0 || opts.emulation.networkPreset !== "online" || opts.emulation.colorScheme !== "auto")) {
    lines.push(
      `Emulation: ${opts.emulation.preset} (${opts.emulation.width || "auto"}x${opts.emulation.height || "auto"}), colorScheme=${opts.emulation.colorScheme}, network=${opts.emulation.networkPreset}`,
    );
  }
  const errorAndWarn = opts.logs.filter((l) => l.level === "error" || l.level === "warn").slice(-15);
  if (errorAndWarn.length > 0) {
    lines.push("Captured console issues:");
    for (const item of errorAndWarn) {
      const loc = item.source ? ` (${item.source}${item.line ? `:${item.line}` : ""})` : "";
      const text = item.text ?? item.message ?? "";
      lines.push(`- [${item.level.toUpperCase()}] ${text}${loc}`);
    }
  } else {
    lines.push("No runtime console errors recorded on this page.");
  }

  const failedReqs = (opts.network ?? [])
    .filter((n) => Boolean(n.failedReason) || (typeof n.status === "number" && n.status >= 400))
    .slice(-10);
  if (failedReqs.length > 0) {
    lines.push("Failed HTTP requests:");
    for (const req of failedReqs) {
      lines.push(`- ${req.method} ${req.status ?? req.failedReason ?? "ERR"} ${req.url}`);
    }
  }

  if (opts.inspectedElement) {
    lines.push("");
    lines.push(formatElementForAi(opts.inspectedElement, opts.url));
  }

  if (opts.audit) {
    lines.push("");
    lines.push(
      `Project Audit Score: ${opts.audit.summary.score}/100 (errors=${opts.audit.summary.errorCount}, httpFail=${opts.audit.summary.failedRequestsCount}, layout=${opts.audit.summary.layoutIssueCount}, a11y=${opts.audit.summary.a11yIssueCount}, seo=${opts.audit.summary.seoIssueCount})`,
    );
    for (const issue of opts.audit.issues.slice(0, 12)) {
      lines.push(`- [${issue.category}/${issue.severity}] ${issue.title}: ${issue.detail}`);
    }
  }

  lines.push("\nPlease inspect this browser state and help debug or update the app.");
  return lines.join("\n");
}
