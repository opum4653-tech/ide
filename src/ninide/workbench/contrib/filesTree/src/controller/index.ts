/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotMap } from "@ninide/ui-slots";
import type { LazyFileTreeEntry } from "../components/LazyFileTree";

export type { SlotMap };

export { FileTree } from "../components/FileTree";
export { LazyFileTree } from "../components/LazyFileTree";
export type {
  LazyFileTreeProps,
  LazyFileTreeEntry,
} from "../components/LazyFileTree";
export type {
  FileTreeProps,
  FileTreeContextMenuItem,
} from "../components/FileTree";
export { FileTreeRow } from "../components/FileTreeRow";
export type { FileTreeRowProps } from "../components/FileTreeRow";

export {
  flattenTree,
  findNode,
  collectSubtreeIds,
  ancestorsOf,
  rangeSelect,
  canDrop,
  sortNodes,
  sortTree,
  moveNode,
} from "../lib/treeUtils";
export type { TreeNode, TreeNodeId } from "../lib/treeUtils";

declare module "@ninide/ui-slots" {
  interface SlotMap {

    "files.tree": {
      kind: "single";
      scope: "session-maybe";
      owner: {
        rootPath?: string;
        selectedPath?: string;
        onFileSelect(path: string): void;
        onToast?(message: string): void;
        loadDir?(dirPath: string): Promise<LazyFileTreeEntry[]>;
        onReveal?(path: string): void;
      };
    };
  }
}
