/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type LspMarkerSeverity = "error" | "warning" | "info" | "hint";

export interface LspMarker {
  file: string;
  line: number;
  column: number;
  endLine?: number;
  endColumn?: number;
  severity: LspMarkerSeverity;
  code?: string;
  source: string;
  message: string;
}

export interface LspSymbolInfo {
  file: string;
  name: string;
  kind: string;
  line: number;
  signature: string;
}
