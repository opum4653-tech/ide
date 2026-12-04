/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { wrapIpcHandler } from "../../ipc/wrap";

interface HashContentArgs {
  content: string | Uint8Array;
}

interface HashContentResult {
  hash: string | null;
  error?: string;
}

function computeHash(
  args: unknown,
  hashFn: (content: string | Uint8Array) => string,
): HashContentResult {
  const candidate = args as Partial<HashContentArgs> | null | undefined;
  if (
    candidate === null ||
    typeof candidate !== "object" ||
    (typeof candidate.content !== "string" && !(candidate.content instanceof Uint8Array))
  ) {
    return { hash: null, error: "invalid content: expected { content: string | Uint8Array }" };
  }
  try {

    return { hash: hashFn(candidate.content) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { hash: null, error: `hashFn threw: ${message}` };
  }
}

export function registerPluginHashIpc(
  hashFn: (content: string | Uint8Array) => string = (content) => `sha256-${content.length}`,
): void {
  wrapIpcHandler(
    "plugin:hash-content",
    (_event, args) => computeHash(args, hashFn),
  );
}

export function hashContent(
  args: unknown,
  hashFn: (content: string | Uint8Array) => string = (content) => `sha256-${content.length}`,
): HashContentResult {
  return computeHash(args, hashFn);
}
