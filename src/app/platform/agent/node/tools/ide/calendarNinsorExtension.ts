/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";

import {
  createCalendarToolDefinitions,
  type CalendarToolHandlers,
} from "@app/capabilityCalendar";

import { calendarHandlers } from "@app/capabilityCalendar";

const liveHandlers: CalendarToolHandlers = {
  list: (input) => calendarHandlers.list(input as never) as Promise<unknown>,
  create: (input) => calendarHandlers.create(input as never) as Promise<unknown>,
  update: (id, patch) => calendarHandlers.update(id, patch as never) as Promise<unknown>,
  updateInRoom: (id, roomId, patch) =>
    calendarHandlers.updateInRoom(id, roomId, patch as never) as Promise<unknown>,
  remove: (id) => calendarHandlers.remove(id) as Promise<unknown>,
  removeInRoom: (id, roomId) =>
    calendarHandlers.removeInRoom(id, roomId) as Promise<unknown>,
};

export function createCalendarNinsorExtension(): ExtensionFactory {
  return (ninsorAgent: ExtensionAPI) => {
    const api = ninsorAgent as unknown as {
      registerTool?: (tool: unknown) => void;
    };
    if (typeof api.registerTool !== "function") return;

    const tools = createCalendarToolDefinitions(liveHandlers);
    for (const tool of tools) {
      api.registerTool(tool);
    }
  };
}

export const calendarNinsorFactory: ExtensionFactory = createCalendarNinsorExtension();
