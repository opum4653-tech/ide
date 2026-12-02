/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { visit } from "unist-util-visit";
import type { Root, Element } from "hast";

export function rehypeInlineCode() {
  return (root: Root) => {
    visit(root, "element", (node: Element, _index, parent) => {
      if (node.tagName !== "code") return;
      const isCodeBlock =
        parent &&
        parent.type === "element" &&
        (parent as Element).tagName === "pre";
      if (!node.data) node.data = {};
      (node.data as { inline?: boolean }).inline = !isCodeBlock;
    });
  };
}
