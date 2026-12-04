/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { DropdownMenu } from "@ninide/ui-primitives";
import type { WorkspaceView } from "@/lib/ui/useUnifiedTabs";
import {
  FileTextIcon,
  FolderIcon,
  GlobeIcon,
  ChevronDownIcon,
} from "@ninide/ui-primitives/icons";

export interface ViewDef {
  value: WorkspaceView;
  label: string;
   
  icon: () => React.ReactNode;
   
  hidden?: boolean;
}

export function ViewSelector({
  view,
  views,
  onChange,
}: {
  view: WorkspaceView;
  views: ViewDef[];
  onChange: (v: WorkspaceView) => void;
}) {
  const [open, setOpen] = useState(false);

  const visible = views.filter((v) => !v.hidden);
  const current = visible.find((v) => v.value === view) ?? visible[0];

  if (!current) return null;

  return (
    <div className="view-selector">
      <DropdownMenu
        open={open}
        onOpenChange={setOpen}
        onClose={() => setOpen(false)}
        preferredPosition="auto"
        align="left"
        role="listbox"
        className="view-selector__menu"
        trigger={
          <button
            type="button"
            className={"view-selector__pill" + (open ? " view-selector__pill--open" : "")}
            aria-haspopup="listbox"
            aria-expanded={open}
          >
            <span className="view-selector__icon">{current.icon()}</span>
            <span className="view-selector__label">{current.label}</span>
            <ChevronDownIcon
              size="sm"
              className={"view-selector__chevron" + (open ? " view-selector__chevron--up" : "")}
            />
          </button>
        }
      >
        {visible.map((v) => (
          <button
            key={v.value}
            type="button"
            role="option"
            aria-selected={v.value === view}
            className={
              "ninide-dropdown__item view-selector__option" +
              (v.value === view ? " view-selector__option--active ninide-dropdown__item--active" : "")
            }
            onClick={() => {
              onChange(v.value);
              setOpen(false);
            }}
          >
            <span className="view-selector__icon">{v.icon()}</span>
            <span className="view-selector__label">{v.label}</span>
          </button>
        ))}
      </DropdownMenu>
    </div>
  );
}

export function defaultViews(opts: {
  hasChanges: boolean;
}): ViewDef[] {
  return [
    {
      value: "artifacts",
      label: "Artifacts",
      icon: () => <FileTextIcon size="sm" />,
    },
    {
      value: "fileTree",
      label: "Files",
      icon: () => <FolderIcon size="sm" />,
    },
    {
      value: "preview",
      label: "Browser",
      icon: () => <GlobeIcon size="sm" />,
    },
    {
      value: "changes",
      label: "Changes",
      icon: () => <FileTextIcon size="sm" />,
      hidden: !opts.hasChanges,
    },
  ];
}
