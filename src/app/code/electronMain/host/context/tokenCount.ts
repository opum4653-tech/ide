/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getEncoding, type Tiktoken } from "js-tiktoken";

let cachedEncoder: Tiktoken | null = null;

function getEncoder(): Tiktoken {
  if (!cachedEncoder) {
    cachedEncoder = getEncoding("o200k_base");
  }
  return cachedEncoder;
}

/**
 * Computes exact BPE token count via official `js-tiktoken` (`o200k_base`),
 * replacing heuristic `chars / 4` division across main-process context and billing.
 */
export function countTextTokens(text: string): number {
  if (!text) return 0;
  return getEncoder().encode(text).length;
}
