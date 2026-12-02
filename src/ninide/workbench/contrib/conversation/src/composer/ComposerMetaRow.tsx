/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { WorkspaceInfo } from "@ninide/ui-contract/pi-client";
import { WorkspacePicker } from "@ninide/ui-shell";
import { ChevronDownIcon } from "@ninide/ui-primitives/icons";

export function ComposerMetaRow({
  showWorkspacePicker,
  cwd,
  workspaces,
  onSelectWorkspace,
  workspaceLoading,
  onPlaceholder,
}: {
  showWorkspacePicker: boolean;
  cwd?: string;
  workspaces?: WorkspaceInfo[];
  onSelectWorkspace?: (cwd: string) => void;
  workspaceLoading?: boolean;
  onPlaceholder?: (action: string) => void;
}) {
  return (
    <div className="wb-composer-meta">
      {showWorkspacePicker ? (
        <WorkspacePicker
          cwd={cwd}
          workspaces={workspaces!}
          onSelectWorkspace={onSelectWorkspace!}
          loading={workspaceLoading}
        />
      ) : (
        <button
          className="wb-composer-meta__btn"
          onClick={() => onPlaceholder?.("Select workspace")}
        >
          Select workspace <ChevronDownIcon size="sm" />
        </button>
      )}
    </div>
  );
}
