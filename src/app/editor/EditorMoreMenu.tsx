/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { Check, MoreHorizontal } from "lucide-react";
import { DropdownMenu, DropdownMenuDivider } from "@app/primitives";
import { useCommandHandler } from "@app/keybinding";
import { CommandMenuItem } from "@app/keybinding/react";
import { isSvgFile } from "@app/platform/files/fileKind";
import { useGlobalConfirmStore } from "@app/state/globalConfirmStore";
import { OpenedEditorsModal } from "./OpenedEditorsModal";
import { useWorkspaceTabsStore, type WorkspaceEditorTab } from "./workspaceTabsController";

export interface EditorMoreMenuProps {
  activeTab?: WorkspaceEditorTab;
  onToast?: (msg: string) => void;
}

export async function runCloseAllEditors(onToast?: (msg: string) => void): Promise<void> {
  const store = useWorkspaceTabsStore.getState();
  if (store.tabs.length === 0) return;

  if (store.hasDirtyTabs()) {
    const dirtyCount = store.tabs.filter(
      (t) => t.kind === "file" && t.content !== t.savedContent,
    ).length;
    const confirmed = await useGlobalConfirmStore.getState().show({
      title: "Close all editors with unsaved changes?",
      description: `${dirtyCount} open file${dirtyCount === 1 ? " has" : "s have"} unsaved changes that will be discarded if you close all editors.`,
      tone: "warning",
      confirmLabel: "Close All",
      cancelLabel: "Cancel",
    });
    if (!confirmed) return;
  }

  const closed = store.closeAllTabs();
  if (closed > 0) {
    onToast?.(`Closed ${closed} editor${closed === 1 ? "" : "s"}`);
  }
}

export function runCloseSavedEditors(onToast?: (msg: string) => void): void {
  const { closed, keptDirty } = useWorkspaceTabsStore.getState().closeSavedTabs();
  if (closed === 0) {
    onToast?.(
      keptDirty > 0
        ? `No saved editors to close (${keptDirty} unsaved kept open)`
        : "No saved editors to close",
    );
    return;
  }
  onToast?.(
    keptDirty > 0
      ? `Closed ${closed} saved editor${closed === 1 ? "" : "s"} (${keptDirty} unsaved kept open)`
      : `Closed ${closed} saved editor${closed === 1 ? "" : "s"}`,
  );
}

export function EditorMoreMenu({ activeTab, onToast }: EditorMoreMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [openedEditorsOpen, setOpenedEditorsOpen] = useState(false);
  const [recordingCommandId, setRecordingCommandId] = useState<string | null>(null);

  const previewEditorsEnabled = useWorkspaceTabsStore((s) => s.previewEditorsEnabled);
  const groupLocked = useWorkspaceTabsStore((s) => s.groupLocked);
  const togglePreviewEditors = useWorkspaceTabsStore((s) => s.togglePreviewEditors);
  const toggleGroupLocked = useWorkspaceTabsStore((s) => s.toggleGroupLocked);
  const toggleSvgViewMode = useWorkspaceTabsStore((s) => s.toggleSvgViewMode);

  const isSvg = Boolean(activeTab && activeTab.kind === "file" && isSvgFile(activeTab.path));
  const svgSourceMode = activeTab?.svgViewMode === "source";

  useCommandHandler("workbench.action.showAllEditors", () => {
    setOpenedEditorsOpen(true);
  });
  useCommandHandler("workbench.action.togglePreviewEditors", () => {
    togglePreviewEditors();
    onToast?.(previewEditorsEnabled ? "Preview editors disabled" : "Preview editors enabled");
  });
  useCommandHandler("workbench.action.lockEditorGroup", () => {
    toggleGroupLocked();
    onToast?.(groupLocked ? "Editor group unlocked" : "Editor group locked");
  });
  useCommandHandler("workbench.action.configureEditors", () => {
    window.dispatchEvent(new CustomEvent("app:open-settings", { detail: { section: "code" } }));
  });
  useCommandHandler(
    "editor.action.toggleSvgViewMode",
    isSvg && activeTab ? () => toggleSvgViewMode(activeTab.id) : undefined,
  );

  return (
    <>
      <DropdownMenu
        open={menuOpen}
        onOpenChange={(next) => {
          setMenuOpen(next);
          if (!next) setRecordingCommandId(null);
        }}
        onClose={() => {
          setRecordingCommandId(null);
          setMenuOpen(false);
        }}
        disableCloseOnEscape={Boolean(recordingCommandId)}
        className={recordingCommandId ? "app-dropdown--recording" : undefined}
        preferredPosition="below"
        align="right"
        ariaLabel="More editor actions"
        trigger={
          <button
            type="button"
            className="wb-split-pane__menu-btn"
            aria-label="More Actions..."
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="More Actions..."
            data-testid="workspace-editor-more-menu"
            onClick={(e) => e.stopPropagation()}
          >
            <MoreHorizontal size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        }
      >
        {isSvg && activeTab && (
          <>
            <CommandMenuItem
              commandId="editor.action.toggleSvgViewMode"
              label={svgSourceMode ? "Open SVG Preview" : "View SVG Source"}
              icon={null}
              dataTestId="editor-menu-svg-mode"
              recording={recordingCommandId === "editor.action.toggleSvgViewMode"}
              onStartRecord={() => setRecordingCommandId("editor.action.toggleSvgViewMode")}
              onStopRecord={() => setRecordingCommandId(null)}
              onSelect={() => {
                setMenuOpen(false);
                toggleSvgViewMode(activeTab.id);
              }}
            />
            <DropdownMenuDivider />
          </>
        )}

        <CommandMenuItem
          commandId="workbench.action.showAllEditors"
          label="Show Opened Editors"
          icon={null}
          dataTestId="editor-menu-show-opened"
          recording={recordingCommandId === "workbench.action.showAllEditors"}
          onStartRecord={() => setRecordingCommandId("workbench.action.showAllEditors")}
          onStopRecord={() => setRecordingCommandId(null)}
          onSelect={() => {
            setMenuOpen(false);
            setOpenedEditorsOpen(true);
          }}
        />

        <DropdownMenuDivider />

        <CommandMenuItem
          commandId="workbench.action.closeAllEditors"
          label="Close All"
          icon={null}
          dataTestId="editor-menu-close-all"
          recording={recordingCommandId === "workbench.action.closeAllEditors"}
          onStartRecord={() => setRecordingCommandId("workbench.action.closeAllEditors")}
          onStopRecord={() => setRecordingCommandId(null)}
          onSelect={() => {
            setMenuOpen(false);
            void runCloseAllEditors(onToast);
          }}
        />

        <CommandMenuItem
          commandId="workbench.action.closeUnmodifiedEditors"
          label="Close Saved"
          icon={null}
          dataTestId="editor-menu-close-saved"
          recording={recordingCommandId === "workbench.action.closeUnmodifiedEditors"}
          onStartRecord={() => setRecordingCommandId("workbench.action.closeUnmodifiedEditors")}
          onStopRecord={() => setRecordingCommandId(null)}
          onSelect={() => {
            setMenuOpen(false);
            runCloseSavedEditors(onToast);
          }}
        />

        <DropdownMenuDivider />

        <CommandMenuItem
          commandId="workbench.action.togglePreviewEditors"
          label="Enable Preview Editors"
          role="menuitemcheckbox"
          ariaChecked={previewEditorsEnabled}
          icon={previewEditorsEnabled ? <Check size={14} strokeWidth={2} /> : null}
          dataTestId="editor-menu-preview-editors"
          recording={recordingCommandId === "workbench.action.togglePreviewEditors"}
          onStartRecord={() => setRecordingCommandId("workbench.action.togglePreviewEditors")}
          onStopRecord={() => setRecordingCommandId(null)}
          onSelect={() => {
            setMenuOpen(false);
            togglePreviewEditors();
            onToast?.(
              previewEditorsEnabled ? "Preview editors disabled" : "Preview editors enabled",
            );
          }}
        />

        <DropdownMenuDivider />

        <CommandMenuItem
          commandId="workbench.action.lockEditorGroup"
          label="Lock Group"
          role="menuitemcheckbox"
          ariaChecked={groupLocked}
          icon={groupLocked ? <Check size={14} strokeWidth={2} /> : null}
          dataTestId="editor-menu-lock-group"
          recording={recordingCommandId === "workbench.action.lockEditorGroup"}
          onStartRecord={() => setRecordingCommandId("workbench.action.lockEditorGroup")}
          onStopRecord={() => setRecordingCommandId(null)}
          onSelect={() => {
            setMenuOpen(false);
            toggleGroupLocked();
            onToast?.(groupLocked ? "Editor group unlocked" : "Editor group locked");
          }}
        />

        <DropdownMenuDivider />

        <CommandMenuItem
          commandId="workbench.action.configureEditors"
          label="Configure Editors"
          icon={null}
          dataTestId="editor-menu-configure-editors"
          recording={recordingCommandId === "workbench.action.configureEditors"}
          onStartRecord={() => setRecordingCommandId("workbench.action.configureEditors")}
          onStopRecord={() => setRecordingCommandId(null)}
          onSelect={() => {
            setMenuOpen(false);
            window.dispatchEvent(
              new CustomEvent("app:open-settings", { detail: { section: "code" } }),
            );
          }}
        />
      </DropdownMenu>

      <OpenedEditorsModal
        open={openedEditorsOpen}
        onClose={() => setOpenedEditorsOpen(false)}
      />
    </>
  );
}
