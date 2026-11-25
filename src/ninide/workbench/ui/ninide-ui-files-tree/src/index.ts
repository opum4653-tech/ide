 

















import type { SlotMap } from "@ninide/ui-slots";
import type { LazyFileTreeEntry } from "./components/LazyFileTree";

export type { SlotMap };

export { FileTree } from "./components/FileTree";
export { LazyFileTree } from "./components/LazyFileTree";
export type {
  LazyFileTreeProps,
  LazyFileTreeEntry,
} from "./components/LazyFileTree";
export type {
  FileTreeProps,
  FileTreeContextMenuItem,
} from "./components/FileTree";
export { FileTreeRow } from "./components/FileTreeRow";
export type { FileTreeRowProps } from "./components/FileTreeRow";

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
} from "./lib/tree-utils";
export type { TreeNode, TreeNodeId } from "./lib/tree-utils";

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
