/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotMap } from "@ninide/ui-slots";
import type { Context } from "@ninide/cordis";
import type { RendererPlugin } from "@ninide/renderer-host";
import type { SlotCoreLike, UiPlugin } from "@ninide/ui-slots";

export type { SlotCoreLike, UiPlugin, UiRuntimeContext } from "@ninide/ui-slots";
export type {
  RendererPlugin,
  RendererPluginEntry,
  RendererPluginStatus,
  HarnessTransport,
  ClientModuleSystem,
} from "@ninide/renderer-host";

export interface SessionRecord {
  id: string;
  cwd: string;
  title?: string;
  createdAt?: string;
  updatedAt?: string;
  modelId?: string;
}

export interface WorkspaceRecord {
  id: string;
  cwd: string;
  name?: string;
}

export interface Observable<T> {
  getSnapshot(): T;
  subscribe(fn: () => void): () => void;
}

export interface UiRuntime {
  slots: SlotCoreLike;
  sessions: Observable<readonly SessionRecord[]>;
  workspaces: Observable<readonly WorkspaceRecord[]>;
   
  session(id: string): SessionRecord | undefined;
   
  registerBuiltinUi(plugin: UiPlugin | RendererPlugin): Promise<() => Promise<void>>;
   
  applyRemotePlugin(entry: RendererPlugin | UiPlugin): Promise<() => Promise<void>>;
   
  dispose(): void;
}

declare module "@ninide/cordis" {
  interface Context {
     
    ui: UiRuntime;
  }
}

declare module "@ninide/ui-slots" {
  interface SlotMap {

    "plugin.command": {
      kind: "list";
      scope: "root";
      owner: {
        id: string;
        label?: string;
        onExecute?(ctx?: { args?: string }): void;
      };
    };
  }
  interface UiRuntimeContext {
     
    sessions: Observable<readonly SessionRecord[]>;
     
    workspaces: Observable<readonly WorkspaceRecord[]>;
     
    ui: UiRuntime;
  }
  interface GlobalStandardProps {
    useUiRuntime(): UiRuntime;
    useSlot<K extends string>(name: K): {
      entries: readonly unknown[];
      spec: unknown;
    };
    useSession(): SessionRecord | undefined;
    useSessions(): readonly SessionRecord[];
    useWorkspaces(): readonly WorkspaceRecord[];
  }
}
