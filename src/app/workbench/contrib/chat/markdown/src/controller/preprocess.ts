/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import remend from "remend";
import { linkifyMarkdownPaths, stripCodeBlockFilepathComments } from "./fileLinkifier";

const MAX_REPEAT = 200;

export function preprocessMarkdown(
  source: string,
  opts?: { preserveCodeComments?: boolean; complete?: boolean },
): string {
  let result = source;

  result = result.replace(/(.)\1{200,}/g, (match, char: string) => {
    return `${char.repeat(MAX_REPEAT)}…[${match.length - MAX_REPEAT} chars omitted]`;
  });

  if (!opts?.preserveCodeComments) {
    result = stripCodeBlockFilepathComments(result);
  }
  result = linkifyMarkdownPaths(result);

  result = result.replace(/\\\[([\s\S]*?)\\\]/g, (_, content: string) => `$$${content}$$`);
  result = result.replace(/\\\(([\s\S]*?)\\\)/g, (_, content: string) => `$${content}$`);

  if (opts?.complete === false && !opts?.preserveCodeComments) {
    result = remend(result, { linkMode: "text-only" });
  }

  return result;
}
