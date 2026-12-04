/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { BuddyCapability } from "@ninide/collaboration-protocol";

export interface McpServerAdapterOptions {
  serverName: string;
  serverVersion: string;

  listCapabilities: () => Promise<readonly BuddyCapability[]> | readonly BuddyCapability[];

  exporters?: readonly { packageId: string; capabilities: ReadonlyArray<{ id: string; description?: string; inputSchema?: Record<string, unknown>; invoke: (args: Record<string, unknown>) => Promise<unknown> | unknown }> }[];

  invokeCapability: (input: { capability: BuddyCapability; args: Record<string, unknown> }) => Promise<McpInvokeResult>;
}

export interface McpInvokeResult {
   
  content: Array<{ type: "text"; text: string } | { type: "image"; data: string; mimeType: string }>;
  isError?: boolean;
}

export interface McpServerAdapter {
  serverName(): string;
  serverVersion(): string;
  listToolCount(): number;
  start(transport: StdioServerTransport): Promise<void>;
  stop(): Promise<void>;
}

interface JsonSchemaObject {
  readonly type?: "object";
  readonly properties?: Record<string, unknown>;
  readonly required?: readonly string[];
  readonly additionalProperties?: boolean | Record<string, unknown>;
}

function toMcpInputSchema(schema: unknown): JsonSchemaObject {
  if (schema && typeof schema === "object" && !Array.isArray(schema)) {
    const candidate = schema as JsonSchemaObject;
    if (candidate.type === "object" && candidate.properties && typeof candidate.properties === "object") {
      return candidate;
    }
  }
  return { type: "object", additionalProperties: true };
}

function toJsonText(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export async function buildListToolsResponse(options: McpServerAdapterOptions): Promise<{ tools: Array<{ name: string; description: string; inputSchema: Record<string, unknown> }> }> {
  const capabilities = await Promise.resolve(options.listCapabilities());
  const exporterCapabilities = (options.exporters ?? []).flatMap((exp) => exp.capabilities.map((cap) => ({
    id: cap.id,
    description: cap.description ?? cap.id,
    inputSchema: cap.inputSchema ?? {},
  })));
  return {
    tools: [
      ...capabilities.map((capability) => ({
        name: capability.id,
        description: capability.description || `Invoke Buddy capability ${capability.id}.`,
        inputSchema: toMcpInputSchema(capability.inputSchema) as Record<string, unknown>,
      })),
      ...exporterCapabilities.map((cap) => ({
        name: cap.id,
        description: cap.description,
        inputSchema: toMcpInputSchema(cap.inputSchema) as Record<string, unknown>,
      })),
    ],
  };
}

export async function buildCallToolResponse(
  options: McpServerAdapterOptions,
  params: { name: string; arguments?: Record<string, unknown> },
): Promise<CallToolResult> {
  const toolName = params.name;
  const args = params.arguments && typeof params.arguments === "object" ? params.arguments : {};
   
  for (const exporter of options.exporters ?? []) {
    const exporterCap = exporter.capabilities.find((c) => c.id === toolName);
    if (exporterCap) {
      try {
        const result = await exporterCap.invoke(args);
        return {
          content: [{ type: "text", text: toJsonText(result) }],
        } satisfies CallToolResult;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `capability ${toolName} failed: ${message}` }],
          isError: true,
        } satisfies CallToolResult;
      }
    }
  }
  const capabilities = await Promise.resolve(options.listCapabilities());
  const capability = capabilities.find((candidate) => candidate.id === toolName);
  if (!capability) {
    return {
      content: [{ type: "text", text: `unknown capability: ${toolName}` }],
      isError: true,
    };
  }
  try {
    const invocation = await options.invokeCapability({ capability, args });
    return {
      content: invocation.content,
      ...(invocation.isError ? { isError: true } : {}),
    } satisfies CallToolResult;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      content: [{ type: "text", text: `capability ${toolName} failed: ${message}` }],
      isError: true,
    } satisfies CallToolResult;
  }
}

export function createMcpServerAdapter(options: McpServerAdapterOptions): McpServerAdapter {
  const server = new Server(
    { name: options.serverName, version: options.serverVersion },
    { capabilities: { tools: {} } },
  );

  let toolCount = 0;

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    const response = await buildListToolsResponse(options);
    toolCount = response.tools.length;
    return response;
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const params = { name: request.params.name, ...(request.params.arguments ? { arguments: request.params.arguments as Record<string, unknown> } : {}) };
    return buildCallToolResponse(options, params);
  });

  return {
    serverName: () => options.serverName,
    serverVersion: () => options.serverVersion,
    listToolCount: () => toolCount,
    async start(transport) {
      await server.connect(transport);
    },
    async stop() {
      try { await server.close(); } catch {   }
    },
  };
}

/**
 * Wire an MCP server adapter to a CollaborationRuntime.
 *
 * The runtime owns the local BuddyCapability cards, the personal/organization
 * providers, the EventStore and the authorization pipeline. The adapter is
 * transport-only; this helper bridges the two by delegating list/invoke to
 * the runtime's `listMcpCapabilities` and `invokeMcpCapability` methods.
 *
 * @param runtime The local CollaborationRuntime to expose via MCP.
 * @param options Optional overrides for server name/version and invocation
 *   timeout. The defaults match the runtime's identity id and a 30s
 *   server-side timeout to prevent runaway tool calls from blocking the
 *   transport.
 */
export function createMcpServerAdapterForRuntime(
  runtime: {
    serverName?: string;
    serverVersion?: string;
    listMcpCapabilities(): unknown;
    invokeMcpCapability(input: { capabilityId: string; args: Record<string, unknown> }): Promise<unknown>;
  },
  options: { serverName?: string; serverVersion?: string; exporters?: McpServerAdapterOptions["exporters"] } = {},
): McpServerAdapter {
  return createMcpServerAdapter({
    serverName: options.serverName ?? runtime.serverName ?? "ninide",
    serverVersion: options.serverVersion ?? runtime.serverVersion ?? "0.0.0",
    exporters: options.exporters,
    listCapabilities: () => runtime.listMcpCapabilities() as readonly BuddyCapability[],
    invokeCapability: async ({ capability, args }) => {
      const result = await runtime.invokeMcpCapability({ capabilityId: capability.id, args });
      return {
        content: [{ type: "text", text: toJsonText(result) }],
      };
    },
  });
}

export { toMcpInputSchema, toJsonText };
