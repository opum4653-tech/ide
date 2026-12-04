/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Context } from "@ninide/cordis";
import { McpClient, type McpConnectionFactory, type McpPiTools } from "../../../../../../../../packages/capability/mcpClient/src/index";

describe("MCP Resources & Prompts tools", () => {
  it("registers and executes mcpListResources, mcpReadResource, mcpListPrompts, and mcpGetPrompt", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ninide-mcp-"));
    try {
      const ctx = new Context();
      ctx.provide("authorization", {
        registerFlow: () => () => undefined,
        begin: async () => ({ status: "cancelled" }),
      });

      const registered = new Map<string, { execute: (id: string, args: Record<string, unknown>) => Promise<any> }>();
      const pi: McpPiTools = {
        registerTool: (tool) => {
          registered.set(tool.name, tool as any);
          return () => registered.delete(tool.name);
        },
      };

      const factory: McpConnectionFactory = {
        connect: async () => ({
          listTools: async () => [],
          callTool: async () => ({ content: [] }),
          listResources: async () => [{ uri: "mem://notes/1", name: "Notes", mimeType: "text/plain" }],
          readResource: async (uri) => ({ contents: [{ uri, mimeType: "text/plain", text: "Hello MCP Resource" }] }),
          listPrompts: async () => [{ name: "summarize", description: "Summarize doc" }],
          getPrompt: async (name, args) => ({ description: name, messages: [{ role: "user", content: args?.topic ?? "default" }] }),
          close: async () => undefined,
        }),
      };

      const client = new McpClient(
        ctx,
        {
          getCwd: () => dir,
          readConfig: async () => ({
            mcpServers: {
              demo: { command: "node", args: ["-e", ""], enabled: true },
            },
          }),
          readCredential: async () => undefined,
        } as any,
        pi,
        factory,
      );

      await client.reload();

      expect([...registered.keys()].sort()).toEqual([
        "mcpGetPrompt",
        "mcpListPrompts",
        "mcpListResources",
        "mcpReadResource",
      ]);

      const listedRes = await registered.get("mcpListResources")!.execute("1", {});
      expect(listedRes.content[0].text).toContain("mem://notes/1");

      const readRes = await registered.get("mcpReadResource")!.execute("2", {
        serverName: "demo",
        uri: "mem://notes/1",
      });
      expect(readRes.content[0].text).toContain("Hello MCP Resource");

      const promptOut = await registered.get("mcpGetPrompt")!.execute("3", {
        serverName: "demo",
        name: "summarize",
        arguments: { topic: "NinIDE" },
      });
      expect(promptOut.content[0].text).toContain("NinIDE");

      await client.disposeConnectionsAndStop();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
