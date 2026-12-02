/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function shortModelLabel(modelId: string | undefined | null): string {
  if (!modelId) return "";
  let parts = modelId.split("/");
  while (parts.length > 1 && /^custom[-_]/i.test(parts[0])) parts = parts.slice(1);

  if (parts.length <= 2) return parts.join("/");
  return parts.slice(-2).join("/");
}
