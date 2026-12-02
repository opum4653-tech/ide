/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Extension, findChildren } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { createLowlight, common } from "lowlight";

type Lowlight = ReturnType<typeof createLowlight>;

export const CODE_HIGHLIGHT_PLUGIN_KEY = new PluginKey("obCodeHighlight");

interface HastNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: { className?: unknown };
  children?: HastNode[];
}

function toClassNames(properties: HastNode["properties"]): string[] {
  const raw = properties?.className;
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map(String);
  return [String(raw)];
}

function parseNodes(nodes: HastNode[], offset: number, decorations: Decoration[]): number {
  let position = offset;
  for (const node of nodes) {
    if (node.type === "text") {
      position += (node.value ?? "").length;
      continue;
    }
    if (node.type !== "element") continue;
    const classes = toClassNames(node.properties);
    const children = node.children ?? [];
    const length = children.reduce(
      (sum, child) => sum + (child.type === "text" ? (child.value ?? "").length : 0),
      0,
    );
    if (classes.length > 0 && length > 0) {
      decorations.push(Decoration.inline(position, position + length, { class: classes.join(" ") }));
    }
    position = parseNodes(children, position, decorations);
  }
  return position;
}

export function buildCodeDecorations(
  doc: ProseMirrorNode,
  lowlight: Lowlight,
  nodeName = "codeBlock",
): DecorationSet {
  const decorations: Decoration[] = [];
  findChildren(doc, (node) => node.type.name === nodeName).forEach((block) => {
    const language = (block.node.attrs.language as string | null) ?? null;
    if (!language || !lowlight.registered(language)) return;
    const from = block.pos + 1;
    try {
      const tree = lowlight.highlight(language, block.node.textContent) as unknown as HastNode;
      parseNodes(tree.children ?? [], from, decorations);
    } catch {
       
    }
  });
  return DecorationSet.create(doc, decorations);
}

export interface CodeHighlightOptions {
  lowlight: Lowlight;
   
  nodeName: string;
}

export const CodeHighlight = Extension.create<CodeHighlightOptions>({
  name: "obCodeHighlight",

  addOptions() {
    return { lowlight: createLowlight(common), nodeName: "codeBlock" };
  },

  addProseMirrorPlugins() {
    const { lowlight, nodeName } = this.options;
    return [
      new Plugin({
        key: CODE_HIGHLIGHT_PLUGIN_KEY,
        state: {
          init: (_config, state) => buildCodeDecorations(state.doc, lowlight, nodeName),
          apply: (transaction, oldValue) =>
            transaction.docChanged
              ? buildCodeDecorations(transaction.doc, lowlight, nodeName)
              : oldValue,
        },
        props: {
          decorations(state) {
            return CODE_HIGHLIGHT_PLUGIN_KEY.getState(state) as DecorationSet;
          },
        },
      }),
    ];
  },
});
