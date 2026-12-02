/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/// <reference types="vite/client" />

declare module "*.css" {
  const css: string;
  export default css;
}
declare module "@ninide/ui-theme/styles" {
  const css: string;
  export default css;
}
