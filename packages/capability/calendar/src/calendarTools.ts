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
      description: "List calendar events filtered by time range, room, or context reference.",
      parameters: {
        ...objectSchema,
        properties: {
          from: { type: "string", description: "ISO start timestamp (optional)" },
          to: { type: "string", description: "ISO end timestamp (optional)" },
          roomId: { type: "string", description: "Filter by roomId (optional)" },
          contextRef: { type: "string", description: "Filter by contextRef (optional)" },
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
      description: "Create a calendar event; requires user confirmation before sending.",
      parameters: {
        ...objectSchema,
        required: ["title", "start", "end"],
        properties: {
          title: { type: "string" },
          start: { type: "string", description: "ISO start timestamp" },
          end: { type: "string", description: "ISO end timestamp" },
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
      description: "Update calendar event fields by eventId; requires user confirmation.",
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
      description: "Delete a calendar event by eventId; requires user confirmation.",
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
