/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useState } from "react";
import { Paperclip, Wand2, Plus, X } from "lucide-react";
import { DropdownMenu } from "@ninide/ui-primitives";
import {
  ConnectorTabIcon,
  PlanToolIcon,
} from "@ninide/ui-primitives/icons";
import { openPaths } from "@ninide/platform/electron-api";
import { useSessionsStore } from "@/stores/sessionsStore";
import type { HomeModeId } from "@ninide/ui-shared";
import type { AgentEntry } from "@ninide/shared-types";

interface ChatRailProps {

  visible?: boolean;
  onToast?: (msg: string) => void;
  onSelectMode?: (modeId: HomeModeId) => void;
  onSelectExpert?: (agent: AgentEntry) => void;
  onNavigateConnectors?: () => void;
}

export function ChatRail({
  visible = true,
  onToast,
  onSelectMode,
  onSelectExpert,
  onNavigateConnectors,
}: ChatRailProps) {
  const [open, setOpen] = useState(false);
  const currentSessionId = useSessionsStore((s) => s.currentSessionId);

  const pickFiles = useCallback(async () => {
    try {
      const paths = await openPaths({ multiple: true });
      if (paths.length === 0) return;
      onToast?.(`${paths.length} file${paths.length === 1 ? "" : "s"} selected. Preparing to add them to the composer…`);
    } catch {
       
    }
  }, [onToast]);

  if (!visible || !currentSessionId) return null;

  const closeAnd = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };

  return (
    <aside
      className={"chat-rail" + (open ? " chat-rail--open" : "")}
      aria-label="Chat quick actions"
    >
      <DropdownMenu
        open={open}
        onOpenChange={setOpen}
        onClose={() => setOpen(false)}
        preferredPosition="above"
        align="left"
        role="menu"
        ariaLabel="Chat quick actions"
        className="chat-rail__menu"
        trigger={
          <button
            type="button"
            className="chat-rail__trigger"
            aria-label={open ? "Close quick actions" : "Open quick actions"}
            aria-haspopup="menu"
            aria-expanded={open}
            title="Quick actions"
            data-testid="chat-rail-trigger"
          >
            {open ? <X size={16} strokeWidth={2} /> : <Plus size={16} strokeWidth={2} />}
            <span className="chat-rail__trigger-label">{open ? "Close" : "Quick actions"}</span>
          </button>
        }
      >
        <button
          type="button"
          role="menuitem"
          className="ninide-dropdown__item chat-rail__menu-item"
          onClick={closeAnd(() => void pickFiles())}
          title="Add files"
        >
          <Paperclip size={15} strokeWidth={2} />
          <span>Add files</span>
        </button>
        <button
          type="button"
          role="menuitem"
          className="ninide-dropdown__item chat-rail__menu-item"
          onClick={closeAnd(() => onSelectMode?.("working"))}
          title="Switch mode"
        >
          <PlanToolIcon size="md" />
          <span>Switch mode</span>
        </button>
        <button
          type="button"
          role="menuitem"
          className="ninide-dropdown__item chat-rail__menu-item"
          onClick={closeAnd(() =>
            onSelectExpert?.({ id: "open", name: "expert" } as unknown as AgentEntry),
          )}
          title="Open skills and commands"
        >
          <Wand2 size={15} strokeWidth={2} />
          <span>Skills and commands</span>
        </button>
        <button
          type="button"
          role="menuitem"
          className="ninide-dropdown__item chat-rail__menu-item"
          onClick={closeAnd(() => onNavigateConnectors?.())}
          title="View connectors"
        >
          <ConnectorTabIcon size="md" />
          <span>Connectors</span>
        </button>
      </DropdownMenu>
    </aside>
  );
}
