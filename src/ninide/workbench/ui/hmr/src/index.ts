/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { UiPlugin } from "@ninide/ui-slots";

export interface HmrPluginRegistration {
   
  plugin: UiPlugin;
   
  dispose: () => Promise<void>;
}

export interface HmrRegistry {
   
  register(plugin: UiPlugin): Promise<HmrPluginRegistration>;
   
  disposeAll(): Promise<void>;
   
  refresh(): Promise<void>;
}

export function defineHmrRegistry(): HmrRegistry {
  const registrations: HmrPluginRegistration[] = [];
  return {
    async register(plugin) {
      const reg: HmrPluginRegistration = { plugin, dispose: async () => {} };
      registrations.push(reg);
      return reg;
    },
    async disposeAll() {
      for (const r of registrations.slice().reverse()) {
        try { await r.dispose(); } catch {   }
      }
      registrations.length = 0;
    },
    async refresh() {
      for (const r of registrations) {
        try { await r.dispose(); } catch {   }
      }
    },
  };
}

declare module "@ninide/ui-slots" {
  interface GlobalStandardProps {
    useHmr(): HmrRegistry;
  }
}
