import { useCallback, useEffect, useState } from "react";
import { Paperclip, Wand2, Plus, X } from "lucide-react";
import {
  ConnectorTabIcon,
  PlanToolIcon,
} from "@ninide/ui-primitives/icons";
import { openPaths } from "@/lib/platform/electron-api";
import { useSessionsStore } from "@/stores/sessions-store";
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

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const onDocClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest(".chat-rail")) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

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
      <button
        type="button"
        className="chat-rail__trigger"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Close quick actions" : "Open quick actions"}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Quick actions"
        data-testid="chat-rail-trigger"
      >
        {open ? <X size={16} strokeWidth={2} /> : <Plus size={16} strokeWidth={2} />}
        <span className="chat-rail__trigger-label">{open ? "Close" : "Quick actions"}</span>
      </button>
      {open && (
        <div
          className="chat-rail__menu ninide-dropdown"
          role="menu"
          data-testid="chat-rail-menu"
          data-placement="top"
          data-ready="true"
        >
          <button
            type="button"
            role="menuitem"
            className="chat-rail__menu-item"
            onClick={closeAnd(() => void pickFiles())}
            title="Add files"
          >
            <Paperclip size={15} strokeWidth={2} />
            <span>Add files</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="chat-rail__menu-item"
            onClick={closeAnd(() => onSelectMode?.("working"))}
            title="Switch mode"
          >
            <PlanToolIcon size="md" />
            <span>Switch mode</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="chat-rail__menu-item"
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
            className="chat-rail__menu-item"
            onClick={closeAnd(() => onNavigateConnectors?.())}
            title="View connectors"
          >
            <ConnectorTabIcon size="md" />
            <span>Connectors</span>
          </button>
        </div>
      )}
    </aside>
  );
}
