/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback } from "react";
import type { ComponentType } from "react";
import { invoke } from "@ninide/platform/electron-api";
import { listDir } from "@ninide/ui-contract/pi-client";
import { LazyFileTree } from "@ninide/ui-files-tree";
import type { LazyFileTreeEntry } from "@ninide/ui-files-tree";

export interface FileTreeViewProps {
   
  rootPath?: string;
   
  selectedPath?: string;
   
  onFileSelect: (path: string) => void;
   
  onToast?: (msg: string) => void;
   
  loadDir?: (dirPath: string) => Promise<LazyFileTreeEntry[]>;
   
  onReveal?: (path: string) => void;
}

export function FileTreeView({
  rootPath,
  selectedPath,
  onFileSelect,
  onToast,
  loadDir,
  onReveal,
}: FileTreeViewProps) {
  const boundLoadDir = useCallback(
    (dirPath: string) => listDir(dirPath),
    [],
  );
  const boundReveal = useCallback(
    (path: string) => {
      void invoke("shellfs:reveal", {
        path,
        cwd: rootPath ?? null,
      }).catch((e: unknown) => {
        onToast?.(`Failed to reveal in folder: ${String(e).replace(/^Error:\s*/, "")}`);
      });
    },
    [onToast, rootPath],
  );

  return (
    <LazyFileTree
      rootPath={rootPath}
      loadDir={loadDir ?? boundLoadDir}
      selectedPath={selectedPath}
      onFileSelect={onFileSelect}
      onReveal={onReveal ?? boundReveal}
      onToast={onToast}
    />
  );
}

export type FileTreeSlotComponent = ComponentType<FileTreeViewProps>;
