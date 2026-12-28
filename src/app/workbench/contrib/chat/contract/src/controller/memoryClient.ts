/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type AppMemoryScope = "user" | "workspace";

export interface AppMemoryEntry {
  id: string;
  scope: AppMemoryScope;
  cwd?: string;
  title: string;
  body: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AppMemoryListQuery {
  scope?: AppMemoryScope;
  cwd?: string;
  query?: string;
  limit?: number;
}

type Invoke = <T>(channel: string, payload?: unknown) => Promise<T>;

function invokeWith(invoke: Invoke) {
  return {
     
    async list(query: AppMemoryListQuery = {}): Promise<AppMemoryEntry[]> {
      return invoke<AppMemoryEntry[]>("memory:list", { ...query });
    },
    async add(input: { title: string; body: string; scope?: AppMemoryScope; cwd?: string; tags?: string[] }): Promise<AppMemoryEntry> {
      return invoke<AppMemoryEntry>("memory:add", { ...input });
    },
    async update(id: string, patch: { title?: string; body?: string; tags?: string[] }): Promise<AppMemoryEntry> {
      return invoke<AppMemoryEntry>("memory:update", { id, ...patch });
    },
    async remove(id: string): Promise<boolean> {
      const result = await invoke<{ deleted: boolean }>("memory:delete", { id });
      return result?.deleted === true;
    },
  };
}

export type AppMemoryClient = ReturnType<typeof invokeWith>;

export function createMemoryClient(invoke: Invoke): AppMemoryClient {
  return invokeWith(invoke);
}
