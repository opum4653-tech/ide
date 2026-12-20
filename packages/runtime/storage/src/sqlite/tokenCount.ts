/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { encodingForModel } from "js-tiktoken";

let cachedBpeEncoder: ReturnType<typeof encodingForModel> | null | undefined;

export function approxBpeTokens(text: string): number {
  if (!text) return 0;
  if (cachedBpeEncoder === undefined) {
    try {
      cachedBpeEncoder = encodingForModel("gpt-4o");
    } catch {
      cachedBpeEncoder = null;
    }
  }
  return cachedBpeEncoder ? cachedBpeEncoder.encode(text).length : Math.ceil(text.length / 4);
}
