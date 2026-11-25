import { AnchorAlignment, AnchorPosition, layout2d } from "@ninide/base/layout";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, Check, Folder, FolderOpen, Search } from "lucide-react";
import { Skeleton } from "@ninide/ui-primitives";
import { openOne } from "@/lib/platform/electron-api";
import type { WorkspaceInfo } from "@/lib/agent/pi-client";

 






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
  const menuRef = useRef<HTMLUListElement>(null);
  const [placement, setPlacement] = useState<AnchorPosition>(AnchorPosition.BELOW);
  const [query, setQuery] = useState("");

  useLayoutEffect(() => {
    if (!open) return;
    const updatePlacement = () => {
      const trigger = triggerRef.current;
      const menu = menuRef.current;
      if (!trigger || !menu) return;

      const triggerRect = trigger.getBoundingClientRect();
      const menuRect = menu.getBoundingClientRect();
      const layout = layout2d(
        {
          top: 0,
          left: 0,
          width: window.innerWidth,
          height: window.innerHeight,
        },
        { width: menuRect.width, height: menuRect.height },
        {
          top: triggerRect.top,
          left: triggerRect.left,
          width: triggerRect.width,
          height: triggerRect.height,
        },
        {
          anchorAlignment: AnchorAlignment.LEFT,
          anchorPosition: AnchorPosition.BELOW,
        },
      );
      setPlacement(layout.anchorPosition);
    };

    updatePlacement();
    window.addEventListener("resize", updatePlacement);
    window.addEventListener("scroll", updatePlacement, true);
    return () => {
      window.removeEventListener("resize", updatePlacement);
      window.removeEventListener("scroll", updatePlacement, true);
    };
  }, [open, workspaces.length]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);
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
      <button
        ref={triggerRef}
        className="workspace-picker__trigger"
        onClick={() => setOpen((o) => !o)}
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
      {open && (
        <ul
          ref={menuRef}
          className="workspace-picker__menu dropdown-menu"
          role="listbox"
          data-placement={placement === AnchorPosition.ABOVE ? "top" : "bottom"}
        >
          <li className="workspace-picker__search">
            <Search size={14} strokeWidth={1.75} aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search projects"
              aria-label="Search projects"
              autoFocus
            />
          </li>
          <li>
            <button
              type="button"
              className="workspace-picker__item workspace-picker__item--browse"
              onClick={pickFolder}
            >
              <FolderOpen size={14} />
              <span className="workspace-picker__item-name">Choose folder…</span>
            </button>
          </li>
          {filteredWorkspaces.length === 0 && (
            <li className="workspace-picker__empty">No recent workspaces</li>
          )}
          {filteredWorkspaces.map((w) => (
            <li key={w.cwd}>
              <button
                type="button"
                className={
                  "workspace-picker__item" +
                  (w.cwd === cwd ? " workspace-picker__item--active" : "")
                }
                onClick={() => {
                  onSelectWorkspace(w.cwd);
                  setOpen(false);
                }}
                role="option"
                aria-selected={w.cwd === cwd}
                title={w.cwd}
              >
                <span className="workspace-picker__item-name">{folderName(w.cwd)}</span>
                <span className="workspace-picker__item-meta">
                  {w.sessionCount} {w.sessionCount === 1 ? "session" : "sessions"}
                </span>
                {w.cwd === cwd && <Check size={14} className="workspace-picker__check" />}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
