/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createServer } from "node:http";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import ninIDEDebugTools from "./debug";
import { disposeAllDebugTargets } from "./debug/cdpClient";
import ninIDEBrowserTools from "./browser";
import { disposeAllBrowserSessions } from "./browser/session";

type ToolExec = (
  id: string,
  params: Record<string, unknown>,
) => Promise<{ content: Array<{ type: string; text: string }>; details: Record<string, unknown> }>;

function collectTools(factory: (pi: ExtensionAPI) => void): Map<string, { execute: ToolExec }> {
  const tools = new Map<string, { execute: ToolExec }>();
  const fakePi = {
    registerTool: (def: { name: string; execute: ToolExec }) => {
      tools.set(def.name, def);
    },
  } as unknown as ExtensionAPI;
  factory(fakePi);
  return tools;
}

describe("Wave C: Debug/Forensics and Playwright Browser extensions", () => {
  const dirs: string[] = [];

  function makeTmpDir(): string {
    const dir = mkdtempSync(join(tmpdir(), "ninide-wavec-"));
    dirs.push(dir);
    return dir;
  }

  afterEach(async () => {
    disposeAllDebugTargets();
    await disposeAllBrowserSessions();
    while (dirs.length > 0) {
      const d = dirs.pop()!;
      rmSync(d, { recursive: true, force: true });
    }
  });

  it("executes debug & forensics tools against real runtime, stack traces, logs, and HTTP", async () => {
    const root = makeTmpDir();
    const srcFile = join(root, "sample.ts");
    const logFile = join(root, "app.log");
    writeFileSync(srcFile, "const a = 1;\nthrow new Error('boom');\n", "utf8");
    writeFileSync(logFile, "INFO boot\nERROR crashed at line 2\nWARN retry\n", "utf8");

    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const addr = server.address() as { port: number };

    try {
      const tools = collectTools(ninIDEDebugTools({ cwd: root }));
      expect([...tools.keys()].sort()).toEqual([
        "cpuProf",
        "crashBundle",
        "dbgAttach",
        "dbgBreak",
        "dbgEval",
        "dbgStack",
        "dbgStep",
        "heapSnap",
        "httpProbe",
        "logTail",
        "stackParse",
      ]);

      const tail = await tools.get("logTail")!.execute("1", { path: "app.log", pattern: "ERROR" });
      expect(tail.content[0]!.text).toContain("crashed at line 2");

      const parsed = await tools.get("stackParse")!.execute("2", {
        stacktrace: `Error: boom\n    at main (${srcFile}:2:7)`,
      });
      expect(parsed.details.count).toBe(1);
      expect(parsed.content[0]!.text).toContain("throw new Error('boom')");

      const heap = await tools.get("heapSnap")!.execute("3", {});
      expect(Number(heap.details.heapUsedMB)).toBeGreaterThan(0);

      const cpu = await tools.get("cpuProf")!.execute("4", { durationMs: 120 });
      expect(cpu.details.ok).toBe(true);

      const probe = await tools.get("httpProbe")!.execute("5", { url: `http://127.0.0.1:${addr.port}/health` });
      expect(probe.details.ok).toBe(true);
      expect(probe.details.status).toBe(200);

      const bundle = await tools.get("crashBundle")!.execute("6", {});
      expect(bundle.details.ok).toBe(true);
    } finally {
      server.close();
    }
  });

  it("executes all 11 Playwright browser automation & visual inspection tools", { timeout: 30_000 }, async () => {
    const root = makeTmpDir();
    const server = createServer((_req, res) => {
      res.writeHead(200, { "content-type": "text/html" });
      res.end(`
        <!doctype html>
        <html lang="en">
          <head><title>NinIDE Test Page</title></head>
          <body>
            <h1>Hello NinIDE</h1>
            <button id="go" style="color: rgb(255, 0, 0);">Run Check</button>
            <input id="box" aria-label="Search query" />
            <div id="out"></div>
            <script>
              document.getElementById('go').addEventListener('click', () => {
                document.getElementById('out').textContent = document.getElementById('box').value || 'clicked';
              });
            </script>
          </body>
        </html>
      `);
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
    const addr = server.address() as { port: number };

    try {
      const tools = collectTools(ninIDEBrowserTools({ cwd: root }));
      expect([...tools.keys()].sort()).toEqual([
        "inAppBrowser",
        "webA11y",
        "webClick",
        "webConsole",
        "webCss",
        "webDiff",
        "webDom",
        "webNet",
        "webOpen",
        "webShot",
        "webType",
        "webWait",
      ]);

      const opened = await tools.get("webOpen")!.execute("1", { url: `http://127.0.0.1:${addr.port}/` });
      const sid = String(opened.details.id);

      await tools.get("webType")!.execute("2", { sessionId: sid, selector: "#box", text: "alpha" });
      await tools.get("webClick")!.execute("3", { sessionId: sid, selector: "#go" });
      await tools.get("webWait")!.execute("4", { sessionId: sid, selector: "#out" });

      const dom = await tools.get("webDom")!.execute("5", { sessionId: sid });
      expect(dom.content[0]!.text).toContain("alpha");

      const css = await tools.get("webCss")!.execute("6", { sessionId: sid, selector: "#go", properties: ["color"] });
      expect(css.content[0]!.text).toContain("rgb(255, 0, 0)");

      const a11y = await tools.get("webA11y")!.execute("7", { sessionId: sid });
      expect(a11y.details.hasTitle).toBe(true);
      expect(a11y.details.htmlLang).toBe("en");

      const con = await tools.get("webConsole")!.execute("8", { sessionId: sid });
      expect(con.details.count).toBe(0);

      const netRes = await tools.get("webNet")!.execute("9", { sessionId: sid });
      expect(Number(netRes.details.count)).toBeGreaterThanOrEqual(1);

      await tools.get("webShot")!.execute("10", { sessionId: sid, outputPath: "shotA.png" });
      await tools.get("webShot")!.execute("11", { sessionId: sid, outputPath: "shotB.png" });

      const diff = await tools.get("webDiff")!.execute("12", { baselinePath: "shotA.png", currentPath: "shotB.png" });
      expect(diff.details.identical).toBe(true);
    } finally {
      server.close();
    }
  });
});
