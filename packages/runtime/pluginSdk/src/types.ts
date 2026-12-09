/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";

export const APP_PLUGIN_SCHEMA = "app.plugin.v1" as const;

export const APP_PLUGIN_PROTOCOL = 1 as const;

export const appPluginTracks = ["pi", "cordis", "ui", "harness"] as const;
export type AppPluginTrack = (typeof appPluginTracks)[number];

export interface AppCordisSink {
  plugin(ctor: new (ctx: unknown, config?: unknown) => unknown, config?: unknown): void;
  provide(name: string, value: unknown): void;
  set(name: string, value: unknown): void;
}

export interface AppUISink {
  register(slotKey: string, contribution: AppSlotContribution): void;
  unregister(slotKey: string): void;
}

export interface AppHarnessSink {
  load(declaration: AppHarnessDeclaration): Promise<() => Promise<void>>;
}

export type AppSlotContribution =
  | { type: "react-component"; component: string; props?: Record<string, unknown> }
  | { type: "menu-item"; label: string; accelerator?: string; onClick: string }
  | { type: "status-bar"; id: string; getText: string };

export type AppSlotMap = Readonly<Record<string, AppSlotContribution>>;

export interface AppHarnessDeclaration {
  readonly contributes?: Readonly<Record<string, unknown>>;
}

export interface AppPlugin {
   
  readonly name: string;
   
  readonly version: string;
   
  readonly engines?: { readonly app?: string };
   
  readonly main?: string;

  readonly pi?: ExtensionFactory | AppSerializedExtensionFactory;
   
  readonly cordis?: (ctx: AppCordisSink) => void | Promise<void>;
   
  readonly ui?: AppSlotMap;
   
  readonly harness?: AppHarnessDeclaration;
}

export interface AppSerializedExtensionFactory {

  readonly handlers?: Readonly<Record<string, string>>;

  readonly tools?: readonly string[];

  readonly commands?: readonly string[];

  readonly factory?: ExtensionFactory;
}

export interface AppSerializedPlugin {
  readonly name: string;
  readonly version: string;
  readonly manifestPath: string;
  readonly tracks: ReadonlyArray<AppPluginTrack>;
  readonly factory: ExtensionFactory;
   
  readonly diagnostics: ReadonlyArray<string>;
}

export type AppSerializablePlugin = Omit<AppPlugin, "pi" | "cordis"> & {
  readonly pi?: AppSerializedExtensionFactory;
};

export type ExtensionApiStub = Pick<ExtensionAPI, "registerTool" | "registerCommand">;
