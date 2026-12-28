/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { getNativeIndexer } from "@app/agents/platform";
import { getEncoding, type Tiktoken } from "js-tiktoken";

let cachedEncoder: Tiktoken | null = null;

function getEncoder(): Tiktoken {
  if (!cachedEncoder) {
    cachedEncoder = getEncoding("o200k_base");
  }
  return cachedEncoder;
}

/**
 * Computes exact BPE token count (`o200k_base`), preferring the compiled Rust N-API
 * `tiktoken-rs` addon when present and falling back cleanly to `js-tiktoken`.
 */
export function countTextTokens(text: string): number {
  if (!text) return 0;
  const native = getNativeIndexer();
  if (native) {
    try {
      return native.countTokens(text, "o200k_base");
    } catch {
      // Fall back to js-tiktoken
    }
  }
  return getEncoder().encode(text).length;
}
