/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync } from "node:fs";
import { registerRendererProtocol } from "../rendererProtocol";

export interface ComputerUseOverlayBootConfig {
  preloadPath: string;
  rendererIndex: string;
  rendererUrl: string;
}

let bootConfig: ComputerUseOverlayBootConfig | null = null;
let protocolRegistered = false;

export function setComputerUseOverlayBootConfig(config: ComputerUseOverlayBootConfig): void {
  bootConfig = config;
}

export function getComputerUseOverlayBootConfig(): ComputerUseOverlayBootConfig | null {
  if (bootConfig && !protocolRegistered && existsSync(bootConfig.rendererIndex)) {
    try {
      registerRendererProtocol(bootConfig.rendererIndex);
    } catch {
      // Scheme handler may already be registered by main window creation
    }
    protocolRegistered = true;
  }
  return bootConfig;
}
