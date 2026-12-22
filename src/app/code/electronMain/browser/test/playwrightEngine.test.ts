/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runBrowserAction } from "../external/actions";
import { BrowserSession } from "../external/session";

const tempDirs: string[] = [];
const servers: Server[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("playwright browser session", () => {
  it("opens a real Chromium page, snapshots, fills, clicks and screenshots it", async () => {
    const html = [
      "<!doctype html><html><head><title>Browser Test</title></head><body>",
      "<h1>Hello</h1>",
      "<input id=\"name\" />",
      "<button id=\"go\" onclick=\"document.getElementById('out').textContent='Hi '+document.getElementById('name').value\">Go</button>",
      "<div id=\"out\"></div>",
      "</body></html>",
    ].join("");
    const server = createServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(html);
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;

    const profileDir = mkdtempSync(join(tmpdir(), "app-playwright-test-"));
    tempDirs.push(profileDir);
    const session = new BrowserSession({
      getSettings: () => ({ externalBrowser: "default", externalBrowserPath: "" }),
      profileDir,
      headless: true,
    });

    try {
      const opened = await session.openUrl(`http://127.0.0.1:${port}/`);
      expect(opened.ok).toBe(true);

      const snapshot = await runBrowserAction(session, "snapshot", {});
      expect(snapshot.title).toBe("Browser Test");
      const elements = snapshot.elements as Array<{ ref: string; tag: string }>;
      const inputRef = elements.find((element) => element.tag === "input")?.ref;
      const buttonRef = elements.find((element) => element.tag === "button")?.ref;
      expect(inputRef).toBeDefined();
      expect(buttonRef).toBeDefined();

      await runBrowserAction(session, "fill", { ref: inputRef, value: "NinIDE" });
      await runBrowserAction(session, "click", { ref: buttonRef });
      const evaluated = await runBrowserAction(session, "evaluate", {
        expression: "document.getElementById('out').textContent",
      });
      expect(evaluated.value).toBe("Hi NinIDE");

      const screenshot = await runBrowserAction(session, "screenshot", {});
      expect(String(screenshot.base64Png ?? "").length).toBeGreaterThan(100);
      expect(session.getStatus().connected).toBe(true);
    } finally {
      await session.dispose();
    }
  }, 60_000);
});
