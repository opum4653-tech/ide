/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Node, mergeAttributes } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { MermaidNodeView } from "../components/MermaidNodeView";

export interface MermaidBlockOptions {
   
  HTMLAttributes: Record<string, unknown>;
   
  defaultCode: string;
}

export const DEFAULT_MERMAID_CODE = "graph TD\n  A[Start] --> B{Condition}\n  B -->|Yes| C[Execute]\n  B -->|No| D[End]";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    mermaidBlock: {
       
      setMermaidBlock: (code?: string) => ReturnType;
       
      updateMermaidBlock: (code: string) => ReturnType;
    };
  }
}

export const MermaidBlock = Node.create<MermaidBlockOptions>({
  name: "mermaidBlock",

  group: "block",
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { HTMLAttributes: {}, defaultCode: DEFAULT_MERMAID_CODE };
  },

  addAttributes() {
    return {
      code: {
        default: "",
        parseHTML: (element) =>
          element.getAttribute("data-code") ?? element.textContent ?? "",
        renderHTML: (attributes) => ({ "data-code": attributes.code }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="mermaid"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        "data-type": "mermaid",
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(MermaidNodeView);
  },

  addCommands() {
    return {
      setMermaidBlock:
        (code) =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs: { code: code ?? this.options.defaultCode },
          }),
      updateMermaidBlock:
        (code) =>
        ({ tr, state, dispatch }) => {
          const { from } = state.selection;
          const node = state.doc.nodeAt(from);
          if (!node || node.type.name !== this.name) return false;
          if (dispatch) tr.setNodeMarkup(from, this.type, { ...node.attrs, code });
          return true;
        },
    };
  },
});
