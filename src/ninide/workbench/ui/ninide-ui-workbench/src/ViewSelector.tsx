 





import { AnchorAlignment, AnchorPosition, layout2d } from "@ninide/base/layout";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { WorkspaceView } from "@/lib/ui/use-unified-tabs";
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
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);
  const [placement, setPlacement] = useState<AnchorPosition>(AnchorPosition.BELOW);

   
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const visible = views.filter((v) => !v.hidden);
  const current = visible.find((v) => v.value === view) ?? visible[0];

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
  }, [open, visible.length]);

  if (!current) return null;

  return (
    <div className="view-selector" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className={"view-selector__pill" + (open ? " view-selector__pill--open" : "")}
        onClick={() => setOpen((v) => !v)}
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
      {open && (
        <ul
          ref={menuRef}
          className="view-selector__menu ninide-dropdown"
          role="listbox"
          data-placement={placement === AnchorPosition.ABOVE ? "top" : "bottom"}
          data-ready="true"
        >
          {visible.map((v) => (
            <li key={v.value}>
              <button
                type="button"
                role="option"
                aria-selected={v.value === view}
                className={
                  "view-selector__option" +
                  (v.value === view ? " view-selector__option--active" : "")
                }
                onClick={() => {
                  onChange(v.value);
                  setOpen(false);
                }}
              >
                <span className="view-selector__icon">{v.icon()}</span>
                <span className="view-selector__label">{v.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

 
export function defaultViews(opts: {
  hasChanges: boolean;
}): ViewDef[] {
  return [
    {
      value: "artifacts",
      label: "产物",
      icon: () => <FileTextIcon size="sm" />,
    },
    {
      value: "fileTree",
      label: "文件树",
      icon: () => <FolderIcon size="sm" />,
    },
    {
      value: "preview",
      label: "浏览器",
      icon: () => <GlobeIcon size="sm" />,
    },
    {
      value: "changes",
      label: "变更",
      icon: () => <FileTextIcon size="sm" />,
      hidden: !opts.hasChanges,
    },
  ];
}
