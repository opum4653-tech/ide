/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { z } from "zod";

export interface ExtensionApi {
  registerSlot(name: string, kind: "list" | "keyed", scope: "root" | "session", payload: unknown): void;
  unregisterSlot(name: string, payloadId?: string): void;
  registerCommand(id: string, label: string, onExecute: (ctx?: { args?: string }) => void): void;
  unregisterAll(): void;
}

const PluginManifestShape = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
  description: z.string().min(1),
  author: z.string().optional(),
  contributes: z.record(z.string(), z.any()).optional(),
});

export type PluginManifest = z.infer<typeof PluginManifestShape>;

export interface ExtensionConfig {
  manifest: PluginManifest;
  setup: (api: ExtensionApi) => void | (() => void);
}

export interface Extension {
  manifest: PluginManifest;
  dispose: () => void;
}

export function defineExtension(config: ExtensionConfig): Extension {
  const parsed = PluginManifestShape.safeParse(config.manifest);
  if (!parsed.success) {
    throw new Error(
      `[defineExtension] invalid manifest: ${parsed.error.issues.map((i) => i.message).join("; ")}`
    );
  }

  const registered: Array<() => void> = [];

  const api: ExtensionApi = {
    registerSlot(name, kind, scope, payload) {
      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("ninide:register-slot", { detail: { name, kind, scope, payload } })
        );
      }
      registered.push(() => {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("ninide:unregister-slot", { detail: { name } }));
        }
      });
    },
    unregisterSlot(name) {
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("ninide:unregister-slot", { detail: { name } }));
      }
    },
    registerCommand(id, label, onExecute) {

      if (typeof window !== "undefined") {
        window.dispatchEvent(
          new CustomEvent("ninide:register-command", { detail: { id, label, onExecute } })
        );
      }
      registered.push(() => {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("ninide:unregister-command", { detail: { id } }));
        }
      });
    },
    unregisterAll() {
      for (const r of registered) r();
      registered.length = 0;
    },
  };

  const userCleanup = config.setup(api);

  return {
    manifest: parsed.data,
    dispose: () => {
      if (typeof userCleanup === "function") userCleanup();
      api.unregisterAll();
    },
  };
}
