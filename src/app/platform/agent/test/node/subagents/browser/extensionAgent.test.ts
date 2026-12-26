/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { inspectExtension } from "../../../../node/subagents/browser/extensionInspect";
import {
  CHROME_AGENT_TOOL_NAME,
  registerChromeExtensionAgentTool,
} from "../../../../node/subagents/browser/extensionTool";

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeExtension(manifest: Record<string, unknown>, files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "app-ext-inspect-"));
  tempDirs.push(dir);
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
  for (const [rel, content] of Object.entries(files)) {
    const full = join(dir, rel);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, content, "utf8");
  }
  return dir;
}

describe("chromeAgent extension inspection and tool registration", () => {
  it("flags scripts that exist in the folder but are not referenced by manifest.json or HTML", () => {
    const dir = makeExtension(
      {
        manifest_version: 3,
        name: "Sample SEO Extension",
        version: "1.0.0",
        action: { default_popup: "popup.html" },
        background: { service_worker: "background.js" },
        content_scripts: [{ matches: ["https://example.com/*"], js: ["content.js"] }],
        permissions: ["storage"],
      },
      {
        "background.js": "console.log('bg');",
        "content.js": "console.log('content');",
        "popup.html": "<html><body><script src=\"popup.js\"></script></body></html>",
        "popup.js": "console.log('popup');",
        "link-checker.js": "console.log('never loaded');",
      },
    );

    const inspection = inspectExtension(dir);
    expect(inspection.ok).toBe(true);
    expect(inspection.manifest?.name).toBe("Sample SEO Extension");
    expect(inspection.manifest?.contentScripts[0]?.js).toEqual(["content.js"]);
    expect(inspection.missingFiles).toEqual([]);
    expect(inspection.unreferencedFiles).toContain("link-checker.js");
    expect(inspection.warnings.some((w) => w.includes("link-checker.js") && w.includes("not referenced"))).toBe(true);
  });

  it("resolves relative ../ references inside nested HTML pages and never marks them missing", () => {
    const dir = makeExtension(
      {
        manifest_version: 3,
        name: "Nested Popup Extension",
        version: "1.0.0",
        action: { default_popup: "src/popup/index.html" },
        background: { service_worker: "src/background.js" },
        content_scripts: [{ matches: ["https://example.com/*"], js: ["src/content.js"] }],
      },
      {
        "src/popup/index.html":
          '<html><head><link rel="stylesheet" href="./styles.css"></head><body><div id="root"></div><script src="../shared/floatingWindow.js"></script><script src="/src/shared/app.js?v=2"></script></body></html>',
        "src/popup/styles.css": "body { margin: 0; }",
        "src/shared/floatingWindow.js": "export const floatingWindow = true;",
        "src/shared/app.js": "console.log('app');",
        "src/background.js": "console.log('bg');",
        "src/content.js": "console.log('content');",
      },
    );

    const inspection = inspectExtension(dir);
    expect(inspection.ok).toBe(true);
    expect(inspection.missingFiles).toEqual([]);
    expect(inspection.errors).toEqual([]);
    expect(inspection.referencedFiles).toContain("src/popup/styles.css");
    expect(inspection.referencedFiles).toContain("src/shared/floatingWindow.js");
    expect(inspection.referencedFiles).toContain("src/shared/app.js");
    expect(inspection.unreferencedFiles).toEqual([]);
  });

  it("warns instead of failing when an HTML reference escapes the extension folder", () => {
    const dir = makeExtension(
      {
        manifest_version: 3,
        name: "Escaping Ref",
        version: "1.0.0",
        action: { default_popup: "src/popup/index.html" },
      },
      {
        "src/popup/index.html": '<html><body><script src="../../../outside.js"></script></body></html>',
      },
    );

    const inspection = inspectExtension(dir);
    expect(inspection.ok).toBe(true);
    expect(inspection.missingFiles).toEqual([]);
    expect(inspection.warnings.some((w) => w.includes("outside the extension root"))).toBe(true);
  });

  it("reports missing referenced files and invalid manifests", () => {
    const dir = makeExtension(
      {
        manifest_version: 3,
        name: "Broken",
        version: "0.1.0",
        background: { service_worker: "missing-bg.js" },
        content_scripts: [{ matches: ["https://example.com/*"], js: ["content.js"] }],
      },
      { "content.js": "console.log('ok');" },
    );
    const inspection = inspectExtension(dir);
    expect(inspection.ok).toBe(false);
    expect(inspection.missingFiles).toContain("missing-bg.js");
    expect(inspection.errors.join(" ")).toContain("missing-bg.js");

    const emptyDir = mkdtempSync(join(tmpdir(), "app-ext-empty-"));
    tempDirs.push(emptyDir);
    const missingManifest = inspectExtension(emptyDir);
    expect(missingManifest.ok).toBe(false);
    expect(missingManifest.errors.join(" ")).toContain("manifest.json");
  });

  it("registers chromeAgent and forwards validated requests to the injected executor", async () => {
    const registered = new Map<string, { execute: (id: string, params: Record<string, unknown>) => Promise<{ details: Record<string, unknown> }> }>();
    const fakePi = {
      registerTool(def: { name: string; execute: (id: string, params: Record<string, unknown>) => Promise<{ details: Record<string, unknown> }> }) {
        registered.set(def.name, def);
      },
    } as unknown as ExtensionAPI;

    const seen: Array<Record<string, unknown>> = [];
    registerChromeExtensionAgentTool(fakePi, async (request) => {
      seen.push(request as unknown as Record<string, unknown>);
      return {
        ok: true,
        goal: request.goal,
        extensionPath: request.extensionPath,
        summary: "Verified",
        inspection: {
          extensionPath: request.extensionPath,
          manifestPath: "manifest.json",
          ok: true,
          referencedFiles: [],
          unreferencedFiles: [],
          missingFiles: [],
          warnings: [],
          errors: [],
        },
        steps: [],
        consoleErrors: [],
        pageErrors: [],
        failedRequests: [],
      };
    });

    expect([...registered.keys()]).toEqual([CHROME_AGENT_TOOL_NAME]);
    const result = await registered.get(CHROME_AGENT_TOOL_NAME)!.execute("1", {
      extensionPath: "ext",
      goal: "Verify popup",
      url: "https://example.com",
    });
    expect(seen[0]).toMatchObject({ extensionPath: "ext", goal: "Verify popup", url: "https://example.com" });
    expect(result.details.ok).toBe(true);
  });
});
