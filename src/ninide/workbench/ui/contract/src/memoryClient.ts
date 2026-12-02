/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type NinIDEMemoryScope = "user" | "workspace";

export interface NinIDEMemoryEntry {
  id: string;
  scope: NinIDEMemoryScope;
  cwd?: string;
  title: string;
  body: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface NinIDEMemoryListQuery {
  scope?: NinIDEMemoryScope;
  cwd?: string;
  query?: string;
  limit?: number;
}

type Invoke = <T>(channel: string, payload?: unknown) => Promise<T>;

function invokeWith(invoke: Invoke) {
  return {
     
    async list(query: NinIDEMemoryListQuery = {}): Promise<NinIDEMemoryEntry[]> {
      return invoke<NinIDEMemoryEntry[]>("memory:list", { ...query });
    },
    async add(input: { title: string; body: string; scope?: NinIDEMemoryScope; cwd?: string; tags?: string[] }): Promise<NinIDEMemoryEntry> {
      return invoke<NinIDEMemoryEntry>("memory:add", { ...input });
    },
    async update(id: string, patch: { title?: string; body?: string; tags?: string[] }): Promise<NinIDEMemoryEntry> {
      return invoke<NinIDEMemoryEntry>("memory:update", { id, ...patch });
    },
    async remove(id: string): Promise<boolean> {
      const result = await invoke<{ deleted: boolean }>("memory:delete", { id });
      return result?.deleted === true;
    },
  };
}

export type NinIDEMemoryClient = ReturnType<typeof invokeWith>;

export function createMemoryClient(invoke: Invoke): NinIDEMemoryClient {
  return invokeWith(invoke);
}
