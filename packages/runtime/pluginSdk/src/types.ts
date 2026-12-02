/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";

export const NINIDE_PLUGIN_SCHEMA = "ninide.plugin.v1" as const;

export const NINIDE_PLUGIN_PROTOCOL = 1 as const;

export const ninIDEPluginTracks = ["pi", "cordis", "ui", "harness"] as const;
export type NinIDEPluginTrack = (typeof ninIDEPluginTracks)[number];

export interface NinIDECordisSink {
  plugin(ctor: new (ctx: unknown, config?: unknown) => unknown, config?: unknown): void;
  provide(name: string, value: unknown): void;
  set(name: string, value: unknown): void;
}

export interface NinIDEUISink {
  register(slotKey: string, contribution: NinIDESlotContribution): void;
  unregister(slotKey: string): void;
}

export interface NinIDEHarnessSink {
  load(declaration: NinIDEHarnessDeclaration): Promise<() => Promise<void>>;
}

export type NinIDESlotContribution =
  | { type: "react-component"; component: string; props?: Record<string, unknown> }
  | { type: "menu-item"; label: string; accelerator?: string; onClick: string }
  | { type: "status-bar"; id: string; getText: string };

export type NinIDESlotMap = Readonly<Record<string, NinIDESlotContribution>>;

export interface NinIDEHarnessDeclaration {
  readonly contributes?: Readonly<Record<string, unknown>>;
}

export interface NinIDEPlugin {
   
  readonly name: string;
   
  readonly version: string;
   
  readonly engines?: { readonly ninide?: string };
   
  readonly main?: string;

  readonly pi?: ExtensionFactory | NinIDESerializedExtensionFactory;
   
  readonly cordis?: (ctx: NinIDECordisSink) => void | Promise<void>;
   
  readonly ui?: NinIDESlotMap;
   
  readonly harness?: NinIDEHarnessDeclaration;
}

export interface NinIDESerializedExtensionFactory {

  readonly handlers?: Readonly<Record<string, string>>;

  readonly tools?: readonly string[];

  readonly commands?: readonly string[];

  readonly factory?: ExtensionFactory;
}

export interface NinIDESerializedPlugin {
  readonly name: string;
  readonly version: string;
  readonly manifestPath: string;
  readonly tracks: ReadonlyArray<NinIDEPluginTrack>;
  readonly factory: ExtensionFactory;
   
  readonly diagnostics: ReadonlyArray<string>;
}

export type NinIDESerializablePlugin = Omit<NinIDEPlugin, "pi" | "cordis"> & {
  readonly pi?: NinIDESerializedExtensionFactory;
};

export type ExtensionApiStub = Pick<ExtensionAPI, "registerTool" | "registerCommand">;
