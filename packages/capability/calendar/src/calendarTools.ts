/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ToolDefinition } from "@earendil-works/pi-coding-agent";

function toolResult(value: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
    details: value,
  };
}
type ToolArgs = Record<string, any>;
const objectSchema = { type: "object", additionalProperties: false };

export interface CalendarToolHandlers {
  list(input?: unknown): Promise<unknown>;
  create(input: unknown): Promise<unknown>;
  update(id: string, patch: unknown): Promise<unknown>;
  updateInRoom(id: string, roomId: string, patch: unknown): Promise<unknown>;
  remove(id: string): Promise<unknown>;
  removeInRoom(id: string, roomId: string): Promise<unknown>;
}

function buildReadOnlyTools(handlers: CalendarToolHandlers): ToolDefinition[] {
  return [
    {
      name: "calendar_list",
      label: "List calendar events",
      description: "列出指定时间范围 / 房间 / 上下文引用的日历事件。",
      parameters: {
        ...objectSchema,
        properties: {
          from: { type: "string", description: "ISO 起始时间（可选）" },
          to: { type: "string", description: "ISO 结束时间（可选）" },
          roomId: { type: "string", description: "按 roomId 过滤（可选）" },
          contextRef: { type: "string", description: "按 contextRef 过滤（可选）" },
        },
      } as ToolDefinition["parameters"],
      execute: async (_id, args: ToolArgs) => toolResult(await handlers.list(args ?? {})),
    },
  ];
}

function buildMutationTools(handlers: CalendarToolHandlers): ToolDefinition[] {
  return [
    {
      name: "calendar_create",
      label: "Create calendar event",
      description: "创建日历事件；发送前需要用户确认。",
      parameters: {
        ...objectSchema,
        required: ["title", "start", "end"],
        properties: {
          title: { type: "string" },
          start: { type: "string", description: "ISO 起始时间" },
          end: { type: "string", description: "ISO 结束时间" },
          timeZone: { type: "string" },
          allDay: { type: "boolean" },
          status: { type: "string", enum: ["confirmed", "tentative", "cancelled"] },
          roomId: { type: "string" },
          contextRefs: { type: "array", items: { type: "string" } },
          description: { type: "string" },
          location: { type: "string" },
          attendees: { type: "array", items: { type: "string" } },
        },
      } as ToolDefinition["parameters"],
      execute: async (_id, args: ToolArgs) => toolResult(await handlers.create(args)),
    },
    {
      name: "calendar_update",
      label: "Update calendar event",
      description: "按 eventId 更新事件字段；需要用户确认。",
      parameters: {
        ...objectSchema,
        required: ["id"],
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          start: { type: "string" },
          end: { type: "string" },
          timeZone: { type: "string" },
          allDay: { type: "boolean" },
          status: { type: "string", enum: ["confirmed", "tentative", "cancelled"] },
          contextRefs: { type: "array", items: { type: "string" } },
          description: { type: "string" },
          location: { type: "string" },
          attendees: { type: "array", items: { type: "string" } },
        },
      } as ToolDefinition["parameters"],
      execute: async (_id, args: ToolArgs) => {
        const id = String(args?.id ?? "");
        if (!id) throw new Error("calendar_update requires an id");
        const { id: _omit, ...patch } = args as { id: string } & ToolArgs;
        return toolResult(await handlers.update(id, patch));
      },
    },
    {
      name: "calendar_remove",
      label: "Remove calendar event",
      description: "按 eventId 删除事件；需要用户确认。",
      parameters: {
        ...objectSchema,
        required: ["id"],
        properties: { id: { type: "string" } },
      } as ToolDefinition["parameters"],
      execute: async (_id, args: ToolArgs) => toolResult(await handlers.remove(String(args?.id ?? ""))),
    },
  ];
}

export function createCalendarToolDefinitions(handlers: CalendarToolHandlers): ToolDefinition[] {
  return [
    ...buildReadOnlyTools(handlers),
    ...buildMutationTools(handlers),
  ];
}

export const CALENDAR_READ_ONLY_TOOL_NAMES = [
  "calendar_list",
] as const;

export function createReadOnlyCalendarToolDefinitions(handlers: CalendarToolHandlers): ToolDefinition[] {
  const names = new Set<string>(CALENDAR_READ_ONLY_TOOL_NAMES);
  return createCalendarToolDefinitions(handlers).filter((tool) => names.has(tool.name));
}
