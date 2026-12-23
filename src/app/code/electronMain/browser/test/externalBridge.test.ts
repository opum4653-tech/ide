/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { inspectExtension } from "../../../../../../packages/agents/main/subagents/browser/src/extensionInspect";
import { BrowserBridgeServer } from "../external/bridgeServer";
import { DEFAULT_BRIDGE_PORT, DEFAULT_BRIDGE_TOKEN, loadBridgeConfig, saveBridgeConfig } from "../external/bridgeStore";

const tempDirs: string[] = [];
const servers: BrowserBridgeServer[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.stop();
  }
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function connectClient(port: number): Promise<WebSocket> {
  return new Promise((resolvePromise, reject) => {
    const client = new WebSocket(`ws://127.0.0.1:${port}`);
    client.once("open", () => resolvePromise(client));
    client.once("error", (error: unknown) => reject(error instanceof Error ? error : new Error(String(error))));
  });
}

function waitForMessage(client: WebSocket, predicate: (msg: Record<string, unknown>) => boolean, timeoutMs = 2000): Promise<Record<string, unknown>> {
  return new Promise((resolvePromise, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out waiting for bridge message")), timeoutMs);
    client.on("message", (raw: unknown) => {
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!predicate(parsed)) return;
      clearTimeout(timer);
      resolvePromise(parsed);
    });
  });
}

describe("external browser bridge", () => {
  it("uses the built-in default port and token so the extension connects after install", () => {
    const dir = mkdtempSync(join(tmpdir(), "app-bridge-store-"));
    tempDirs.push(dir);
    const first = loadBridgeConfig(dir);
    expect(first).toEqual({ port: DEFAULT_BRIDGE_PORT, token: DEFAULT_BRIDGE_TOKEN });
    expect(first.token.length).toBeGreaterThanOrEqual(32);
    const second = loadBridgeConfig(dir);
    expect(second).toEqual(first);
    const saved = saveBridgeConfig({ port: 48000, token: "custom-token" }, dir);
    expect(saved).toEqual({ port: 48000, token: "custom-token" });
    expect(loadBridgeConfig(dir)).toEqual({ port: 48000, token: "custom-token" });
  });

  it("rejects a wrong token and closes the socket", async () => {
    const server = new BrowserBridgeServer({ port: 0, token: "secret-token" });
    servers.push(server);
    const port = await server.start();
    expect(port).toBeGreaterThan(0);

    const client = await connectClient(port);
    const closed = new Promise<number>((resolvePromise) => client.once("close", (code: unknown) => resolvePromise(Number(code))));
    const rejection = waitForMessage(client, (msg) => msg.type === "error");
    client.send(JSON.stringify({ type: "hello", token: "wrong" }));
    const error = await rejection;
    expect(String(error.message)).toContain("token");
    expect(await closed).toBe(1008);
    expect(server.isConnected()).toBe(false);
  });

  it("accepts the correct token and completes a command roundtrip", async () => {
    const server = new BrowserBridgeServer({ port: 0, token: "secret-token" });
    servers.push(server);
    const port = await server.start();

    const client = await connectClient(port);
    client.on("message", (raw: unknown) => {
      const msg = JSON.parse(String(raw)) as Record<string, unknown>;
      if (typeof msg.id === "string") {
        client.send(JSON.stringify({ id: msg.id, ok: true, result: { pong: true, echoed: msg.params } }));
      }
    });
    const welcome = waitForMessage(client, (msg) => msg.type === "welcome");
    client.send(JSON.stringify({ type: "hello", token: "secret-token", client: "test" }));
    await welcome;
    expect(server.isConnected()).toBe(true);

    const result = await server.sendCommand<{ pong: boolean; echoed: Record<string, unknown> }>("ping", { value: 7 }, 2000);
    expect(result).toEqual({ pong: true, echoed: { value: 7 } });
  });

  it("ships a valid unpacked NinIDE Browser Bridge extension", () => {
    const dir = resolve(process.cwd(), "resources/extensions/ninide-browser-bridge");
    const inspection = inspectExtension(dir);
    expect(inspection.ok).toBe(true);
    expect(inspection.errors).toEqual([]);
    expect(inspection.missingFiles).toEqual([]);
    expect(inspection.unreferencedFiles).toEqual([]);
    expect(inspection.manifest?.manifestVersion).toBe(3);
    expect(inspection.manifest?.name).toBe("NinIDE Browser Bridge");
    expect(inspection.manifest?.serviceWorker).toBe("src/background/background.js");
    expect(inspection.manifest?.popup).toBe("src/popup/popup.html");
  });
});
