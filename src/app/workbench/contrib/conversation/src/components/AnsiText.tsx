/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ComponentType } from "react";
import AnsiImport from "ansi-to-react";

type AnsiComponent = ComponentType<{ children?: string }>;

// ansi-to-react@6 ships CommonJS with `exports.__esModule = true; exports.default = Ansi`.
// Under esbuild/Vite `__toESM(..., 1)`, default import can resolve to `{ default: Ansi }`.
const Ansi: AnsiComponent =
  typeof AnsiImport === "function"
    ? AnsiImport
    : (AnsiImport as unknown as { default: AnsiComponent }).default;

export function AnsiText({ text }: { text: string }): JSX.Element {
  return <Ansi>{text}</Ansi>;
}
