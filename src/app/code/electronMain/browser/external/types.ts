/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExternalBrowserTarget } from "../settings";

export interface BridgeConfig {
  port: number;
  token: string;
}

export interface BridgeStatus {
  running: boolean;
  connected: boolean;
  port: number;
  token: string;
  extensionPath: string;
  browserTarget: ExternalBrowserTarget;
  engine?: "playwright";
  bridgeConnected?: boolean;
  browserExecutable?: string;
  connectedAt?: string;
  lastError?: string;
}
