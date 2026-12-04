/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  buildClientHarJson,
  buildCurlSnippet,
  buildFetchSnippet,
  formatBrowserContextForAiReport,
  formatElementForAi,
} from "./browserFormatters";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../../../../../..");

describe("browserFormatters & clean Chromium UI invariants", () => {
  it("formats network fetch/cURL snippets, HAR exports, inspected element context, and full AI report", () => {
    const req = {
      requestId: "req-1",
      tabId: "t1",
      method: "POST",
      url: "https://api.example.com/v1/items",
      status: 500,
      statusText: "Internal Server Error",
      durationMs: 42,
      mimeType: "application/json",
      encodedDataLength: 128,
      requestHeaders: { "content-type": "application/json", ":path": "/v1/items" },
      responseHeaders: { "content-type": "application/json" },
      timestamp: "2026-01-01T00:00:00.000Z",
    };

    const fetchCode = buildFetchSnippet(req);
    expect(fetchCode).toContain('fetch("https://api.example.com/v1/items"');
    expect(fetchCode).toContain('"content-type": "application/json"');
    expect(fetchCode).not.toContain('":path"');

    const curlCode = buildCurlSnippet(req);
    expect(curlCode).toContain('curl -X "POST" "https://api.example.com/v1/items"');
    expect(curlCode).not.toContain('":path"');

    const har = JSON.parse(buildClientHarJson("https://app.example.com", [req])) as {
      log: { version: string; entries: Array<{ response: { status: number } }> };
    };
    expect(har.log.version).toBe("1.2");
    expect(har.log.entries[0]?.response.status).toBe(500);

    const elText = formatElementForAi(
      {
        tabId: "t1",
        selector: "button.submit",
        tagName: "button",
        attributes: { type: "submit" },
        bounds: { x: 10, y: 20, width: 120, height: 36 },
        outerHtml: '<button class="submit">Save</button>',
        computedStyle: { display: "inline-flex", color: "rgb(255, 255, 255)" },
        matchedRules: [],
        boxModel: { width: 120, height: 36, padding: "8px 12px", border: "1px", margin: "0px" },
        textExcerpt: "Save",
      },
      "https://app.example.com",
    );
    expect(elText).toContain("Selector: `button.submit`");
    expect(elText).toContain("Padding: 8px 12px");

    const report = formatBrowserContextForAiReport({
      url: "https://app.example.com",
      emulation: {
        preset: "mobile",
        width: 390,
        height: 844,
        deviceScaleFactor: 3,
        mobile: true,
        hasTouch: true,
        colorScheme: "dark",
        networkPreset: "slow3g",
      },
      logs: [{ id: "c1", tabId: "t1", level: "error", text: "Boom", timestamp: "2026-01-01" }],
      network: [req],
      audit: {
        tabId: "t1",
        url: "https://app.example.com",
        title: "App",
        auditedAt: "2026-01-01T00:00:00.000Z",
        summary: {
          score: 72,
          errorCount: 1,
          failedRequestsCount: 1,
          layoutIssueCount: 1,
          a11yIssueCount: 0,
          seoIssueCount: 0,
          brokenAssetCount: 0,
        },
        runtime: {
          pageErrors: 1,
          consoleErrors: 1,
          consoleWarnings: 0,
          failedNetwork: 1,
          httpErrors: [],
        },
        layout: {
          innerWidth: 390,
          innerHeight: 844,
          scrollWidth: 460,
          scrollHeight: 1200,
          hasHorizontalOverflow: true,
          overflowOffenders: [{ selector: ".hero", right: 460, width: 460 }],
          smallTapTargets: [],
          brokenImages: [],
        },
        accessibility: {
          lang: "en",
          missingAltImages: 0,
          unlabeledInputs: 0,
          unnamedButtons: 0,
          duplicateIdCount: 0,
          skippedHeadings: false,
        },
        performance: {},
        seo: {},
        issues: [
          {
            category: "layout",
            severity: "error",
            title: "Horizontal Overflow Detected",
            detail: "scrollWidth > innerWidth",
            selector: ".hero",
          },
        ],
      },
    });
    expect(report).toContain("Emulation: mobile (390x844), colorScheme=dark, network=slow3g");
    expect(report).toContain("Project Audit Score: 72/100");
    expect(report).toContain("Horizontal Overflow Detected");
  });

  it("enforces Mobile-Chrome single header, zero whiteout backdrop, scrollable official 3-dot menu, and borderless chat styles", () => {
    const previewSrc = readFileSync(
      join(ROOT, "src/ninide/workbench/contrib/workbench/src/components/browser/BrowserPreview.tsx"),
      "utf8",
    );
    const addrSrc = readFileSync(
      join(ROOT, "src/ninide/workbench/contrib/workbench/src/components/browser/BrowserAddressBar.tsx"),
      "utf8",
    );
    const drawerSrc = readFileSync(
      join(ROOT, "src/ninide/workbench/contrib/workbench/src/components/browser/BrowserDrawer.tsx"),
      "utf8",
    );
    const chatCardSrc = readFileSync(
      join(ROOT, "src/ninide/workbench/contrib/conversation/src/components/UnifiedChatCard.tsx"),
      "utf8",
    );
    const miscCssSrc = readFileSync(
      join(ROOT, "src/ninide/workbench/browser/styles/misc.css"),
      "utf8",
    );
    const featuresCssSrc = readFileSync(
      join(ROOT, "src/ninide/workbench/browser/styles/workbenchFeatures.css"),
      "utf8",
    );

    for (const src of [previewSrc, addrSrc, drawerSrc]) {
      expect(src).not.toContain("New Agent Tab");
      expect(src).not.toContain("Take Over");
      expect(src).not.toContain("Allow Agent on User Tab");
      expect(src).not.toContain("browser-agent-banner");
    }
    expect(previewSrc).not.toContain("<BrowserTabBar");
    expect(previewSrc).toContain("browser-preview__backdrop");
    expect(addrSrc).toContain("browser-tab-count-badge");
    expect(addrSrc).toContain("ScrollableMenu");
    expect(addrSrc).toContain("ninide-dropdown--scrollable");
    expect(chatCardSrc).not.toContain("Live output");
    expect(miscCssSrc).not.toContain("rgba(59, 130, 246");
    expect(miscCssSrc).not.toContain("rgb(59, 130, 246)");
    expect(featuresCssSrc).not.toContain(".browser-agent-banner");
    expect(featuresCssSrc).toContain(".browser-tab-count-badge");
    expect(featuresCssSrc).toContain(".browser-preview__backdrop");
  });
});
