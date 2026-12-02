/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Check, Folder, FolderOpen, Search } from "lucide-react";
import { DropdownMenu, DropdownMenuDivider, Skeleton } from "@ninide/ui-primitives";
import { openOne } from "@ninide/platform/electron-api";
import type { WorkspaceInfo } from "@ninide/ui-contract/pi-client";

export function WorkspacePicker({
  cwd,
  workspaces,
  onSelectWorkspace,
  loading,
}: {
   
  cwd?: string;
  workspaces: WorkspaceInfo[];
  onSelectWorkspace: (cwd: string) => void;

  loading?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);

  const shortName = (p: string) => {
    const parts = p.replace(/\\/g, "/").split("/").filter(Boolean);
    return parts.length ? parts.slice(-2).join("/") : p;
  };

  const folderName = (p: string) => {
    const parts = p.replace(/\\/g, "/").split("/").filter(Boolean);
    return parts[parts.length - 1] || "No project";
  };
  const triggerLabel = cwd ? folderName(cwd) : "No project";
  const filteredWorkspaces = workspaces.filter((workspace) =>
    folderName(workspace.cwd).toLowerCase().includes(query.trim().toLowerCase()),
  );

  const pickFolder = async () => {
    try {
      const selected = await openOne({ directory: true, multiple: false, title: "Choose workspace folder" });
      if (!selected) return;
      onSelectWorkspace(selected);
      setOpen(false);
    } catch {
       
    }
  };

  return (
    <div className="workspace-picker" ref={ref}>
      <DropdownMenu
        open={open}
        onOpenChange={setOpen}
        onClose={() => setOpen(false)}
        trigger={
          <button
            ref={triggerRef}
            className="workspace-picker__trigger"
            type="button"
            aria-busy={loading ? "true" : undefined}
          >
            <Folder size={14} strokeWidth={1.75} style={{ marginRight: 6 }} />
            <span className="workspace-picker__label">{triggerLabel}</span>
            {loading ? (
              <span role="status" aria-label="Switching workspace">
                <Skeleton width={14} height={14} circle />
              </span>
            ) : (
              <ChevronDown size={14} strokeWidth={1.75} className="workspace-picker__arrow" />
            )}
          </button>
        }
        className="workspace-picker__menu"
        preferredPosition="below"
        role="listbox"
        ariaLabel="Workspaces"
        repositionDeps={[workspaces.length, query]}
      >
        <div className="ninide-dropdown__search">
          <Search size={14} strokeWidth={1.75} aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search projects"
            aria-label="Search projects"
            autoFocus
          />
        </div>
        <button
          type="button"
          className="ninide-dropdown__item workspace-picker__item--browse"
          onClick={pickFolder}
        >
          <span className="ninide-dropdown__item-icon" aria-hidden="true">
            <FolderOpen size={15} strokeWidth={1.75} />
          </span>
          <span className="ninide-dropdown__item-label">Choose folder…</span>
        </button>
        <DropdownMenuDivider />
        {filteredWorkspaces.length === 0 && (
          <div className="ninide-dropdown__empty">No recent workspaces</div>
        )}
        {filteredWorkspaces.map((w) => (
          <button
            key={w.cwd}
            type="button"
            className={
              "ninide-dropdown__item" +
              (w.cwd === cwd ? " ninide-dropdown__item--active" : "")
            }
            onClick={() => {
              onSelectWorkspace(w.cwd);
              setOpen(false);
            }}
            role="option"
            aria-selected={w.cwd === cwd}
            title={w.cwd}
          >
            <span className="ninide-dropdown__item-label">{folderName(w.cwd)}</span>
            <span className="workspace-picker__item-meta">
              {w.sessionCount} {w.sessionCount === 1 ? "session" : "sessions"}
            </span>
            {w.cwd === cwd && <Check size={14} className="workspace-picker__check" />}
          </button>
        ))}
      </DropdownMenu>
    </div>
  );
}
