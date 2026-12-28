/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { wrapIpcHandler } from "./wrap";
import { recordValue, optionalString, requiredString, optionalStringArray } from "./validation";
import { addMemory, deleteMemory, listMemories, updateMemory, type MemoryScope } from "../../../platform/agent/node/memory/memoryStore";
import { emitDomainChanged } from "./domainEvents";

function memoryScope(value: unknown): MemoryScope | undefined {
  if (value === undefined || value === null) return undefined;
  if (value === "user" || value === "workspace") return value;
  throw new Error(`memory scope must be "user" or "workspace", got ${String(value)}`);
}

export function registerMemoryIpc(): void {
  wrapIpcHandler("memory:list", async (_e, args?: unknown) => {
    const input = args === undefined || args === null ? {} : recordValue(args, "memory:list payload");
    return listMemories({
      ...(memoryScope(input.scope) === undefined ? {} : { scope: memoryScope(input.scope) }),
      ...(input.cwd === undefined ? {} : { cwd: requiredString(input.cwd, "cwd") }),
      ...(input.query === undefined ? {} : { query: optionalString(input.query, "query") }),
      ...(input.limit === undefined ? {} : { limit: Number(input.limit) }),
    });
  });

  wrapIpcHandler("memory:add", async (_e, args: unknown) => {
    const input = recordValue(args, "memory:add payload");
    const scope = memoryScope(input.scope);
    const created = await addMemory({
      ...(scope === undefined ? {} : { scope }),
      ...(input.cwd === undefined ? {} : { cwd: requiredString(input.cwd, "cwd") }),
      title: requiredString(input.title, "title"),
      body: requiredString(input.body, "body"),
      ...(input.tags === undefined ? {} : { tags: optionalStringArray(input.tags, "tags") }),
    });
    emitDomainChanged("memory");
    return created;
  });

  wrapIpcHandler("memory:update", async (_e, args: unknown) => {
    const input = recordValue(args, "memory:update payload");
    const updated = await updateMemory(requiredString(input.id, "id"), {
      ...(input.title === undefined ? {} : { title: requiredString(input.title, "title") }),
      ...(input.body === undefined ? {} : { body: requiredString(input.body, "body") }),
      ...(input.tags === undefined ? {} : { tags: optionalStringArray(input.tags, "tags") }),
    });
    if (!updated) throw new Error(`memory not found: ${String(input.id)}`);
    emitDomainChanged("memory");
    return updated;
  });

  wrapIpcHandler("memory:delete", async (_e, args: unknown) => {
    const input = recordValue(args, "memory delete payload");
    const deleted = await deleteMemory(requiredString(input.id, "id"));
    if (deleted) emitDomainChanged("memory");
    return { deleted };
  });
}
