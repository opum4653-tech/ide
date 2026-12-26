/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentToolResult, ToolDefinition } from "@earendil-works/pi-coding-agent";

export interface McpToolLike {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

export type McpCallToolResultContentItem =
  | { type: "text"; text: string }
  | { type: "image"; mimeType: string; data?: string }
  | { type: "audio"; mimeType: string; data?: string }
  | { type: string; [key: string]: unknown };

export interface McpCallToolResult {
  content: McpCallToolResultContentItem[];
}

export interface McpConnectionLike {
  callTool(name: string, args: Record<string, unknown>, signal?: unknown): Promise<McpCallToolResult>;
}

export type McpToolCallObserver = (event: McpToolCallEvent) => void;

export type McpToolCallEvent =
  | { phase: "start"; callId: string; serverName: string; toolName: string; ninsorAgentToolName: string }
  | {
      phase: "end";
      callId: string;
      serverName: string;
      toolName: string;
      ninsorAgentToolName: string;
      durationMs: number;
      ok: boolean;
      error?: string;
    };

function safeServerName(name: string): string {
  return name.replace(/[^A-Za-z0-9_-]/g, "_");
}

export function mcpToolName(serverName: string, toolName: string): string {
  return `mcp__${safeServerName(serverName)}__${toolName.replace(/[^A-Za-z0-9_-]/g, "_")}`;
}

function toolResult(result: McpCallToolResult): AgentToolResult<McpCallToolResult> {
  const content: Array<{ type: "text"; text: string }> = result.content.map((item) => {
    if (isTextItem(item)) return { type: "text", text: item.text };
    if (isMediaItem(item)) return { type: "text", text: `[${item.type} ${item.mimeType}]` };

    return { type: "text", text: JSON.stringify(item) };
  });
  return { content, details: result };
}

function isTextItem(
  item: McpCallToolResultContentItem,
): item is { type: "text"; text: string } {
  return item.type === "text" && typeof (item as { text?: unknown }).text === "string";
}

function isMediaItem(
  item: McpCallToolResultContentItem,
): item is { type: string; mimeType: string } {
  return (item.type === "image" || item.type === "audio") && typeof (item as { mimeType?: unknown }).mimeType === "string";
}

export function createMcpToolDefinitions(
  serverName: string,
  tools: readonly McpToolLike[],
  connection: McpConnectionLike,
  onCall?: McpToolCallObserver,
): ToolDefinition[] {
  return tools.map((tool) => ({
    name: mcpToolName(serverName, tool.name),
    label: `${serverName}: ${tool.name}`,
    description: tool.description || `Call ${tool.name} on MCP server ${serverName}.`,
    parameters: tool.inputSchema as ToolDefinition["parameters"],
    execute: async (toolCallId, args, signal) => {
      const ninsorAgentToolName = mcpToolName(serverName, tool.name);
      const callId = typeof toolCallId === "string" && toolCallId ? toolCallId : `mcp-${Date.now().toString(36)}`;
      const startedAt = Date.now();
      onCall?.({ phase: "start", callId, serverName, toolName: tool.name, ninsorAgentToolName });
      try {
        const result = await connection.callTool(tool.name, record(args), signal);
        onCall?.({ phase: "end", callId, serverName, toolName: tool.name, ninsorAgentToolName, durationMs: Date.now() - startedAt, ok: true });
        return toolResult(result);
      } catch (error) {
        onCall?.({
          phase: "end",
          callId,
          serverName,
          toolName: tool.name,
          ninsorAgentToolName,
          durationMs: Date.now() - startedAt,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
    },
  }));
}

function record(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  return {};
}
