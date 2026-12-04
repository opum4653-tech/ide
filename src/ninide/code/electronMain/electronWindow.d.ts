/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { AgentBridgeApi } from "@ninide/platform-agent/common";

export {};

declare global {
  interface Window {
    api: {
      invoke<T = unknown>(channel: string, args?: unknown): Promise<T>;
      agent: AgentBridgeApi;
    };
  }
}
