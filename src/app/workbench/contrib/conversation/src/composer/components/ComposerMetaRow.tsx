/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { WorkspaceInfo } from "@app/ui-contract/pi-client";
import { piAnalyzeWorkspace } from "@app/ui-contract/pi-client";
import { WorkspacePicker } from "@app/ui-shell";
import { ChevronDownIcon } from "@app/ui-primitives/icons";
import { BranchPicker } from "./BranchPicker";
import { ExecutionScopePicker } from "./ExecutionScopePicker";
import { ExecutionTargetPicker } from "./ExecutionTargetPicker";

export function ComposerMetaRow({
  placement = "above",
  showWorkspacePicker,
  cwd,
  workspaces,
  onSelectWorkspace,
  workspaceLoading,
  onPlaceholder,
  onToast,
}: {
  placement?: "above" | "below";
  showWorkspacePicker: boolean;
  cwd?: string;
  workspaces?: WorkspaceInfo[];
  onSelectWorkspace?: (cwd: string) => void;
  workspaceLoading?: boolean;
  onPlaceholder?: (action: string) => void;
  onToast?: (msg: string) => void;
}) {
  const preferredPosition = placement === "below" ? "above" : "below";

  return (
    <div
      className={"wb-composer-meta" + (placement === "below" ? " wb-composer-meta--bottom" : "")}
      data-testid={placement === "below" ? "composer-meta-bottom" : "composer-meta-top"}
    >
      {placement === "above" &&
        (showWorkspacePicker ? (
          <WorkspacePicker
            cwd={cwd}
            workspaces={workspaces!}
            onSelectWorkspace={onSelectWorkspace!}
            loading={workspaceLoading}
          />
        ) : onPlaceholder ? (
          <button
            type="button"
            className="wb-composer-meta__btn"
            onClick={() => onPlaceholder("Select workspace")}
          >
            Select workspace <ChevronDownIcon size="sm" />
          </button>
        ) : null)}

      <BranchPicker
        cwd={cwd}
        preferredPosition={preferredPosition}
        onBranchChanged={(branch) => {
          if (cwd) {
            void piAnalyzeWorkspace(cwd, true).catch(() => undefined);
          }
          if (typeof window !== "undefined") {
            window.dispatchEvent(new CustomEvent("app:branch-changed", { detail: { cwd, branch } }));
          }
        }}
        onToast={onToast}
      />

      <ExecutionTargetPicker
        cwd={cwd}
        preferredPosition={preferredPosition}
        onSelectWorkspace={onSelectWorkspace}
        onToast={onToast}
      />

      <ExecutionScopePicker
        preferredPosition={preferredPosition}
        onToast={onToast}
      />
    </div>
  );
}
