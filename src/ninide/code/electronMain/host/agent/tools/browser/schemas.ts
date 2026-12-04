/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { BROWSER_CORE_SPECS, type BrowserToolSpec } from "./schemasCore";
import { DEV_BROWSER_TOOL_SPECS } from "./schemasDev";
import { BROWSER_EXTRA_SPECS } from "./schemasExtras";

export type { BrowserToolSpec };

export const BROWSER_TOOL_SPECS: readonly BrowserToolSpec[] = [
  ...BROWSER_CORE_SPECS,
  ...BROWSER_EXTRA_SPECS,
  ...DEV_BROWSER_TOOL_SPECS,
];

export const BROWSER_TOOL_NAMES: readonly string[] = BROWSER_TOOL_SPECS.map((s) => s.name);
