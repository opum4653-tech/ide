/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { skillsList, agentsList, agentToolsList, type AgentToolDescriptor } from "@ninide/ui-contract/pi-client";
import {
  AnchorAlignment,
  AnchorAxisAlignment,
  AnchorPosition,
  getContextViewMaxHeight,
  layout2d,
} from "@ninide/base/layout";
import { CONNECTOR_LIST } from "@ninide/ui-experts/first-screen";
import { DropdownMenu } from "@ninide/ui-primitives";
import {
  AddIcon,
  ExpertTabIcon,
  SkillTabIcon,
  ConnectorTabIcon,
} from "@ninide/ui-primitives/icons";
import { HOME_MODES, type HomeModeId } from "@ninide/ui-shared";
import { Paperclip, ChevronRight, Wand2, Image as ImageIcon, Wrench } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { AgentEntry, SkillInfo } from "@ninide/shared-types";

interface InputAddMenuProps {
  onPickFiles: () => void;

  onPickImages?: () => void;
  onSelectMode?: (modeId: HomeModeId) => void;
  onSelectExpert?: (agent: AgentEntry) => void;
  onSelectSkill?: (skillName: string) => void;
  onNavigateConnectors?: () => void;
}

type MenuItemId = "add-files" | "add-images" | "mode" | "experts" | "skills" | "connectors" | "tools";

interface MenuItem {
  id: MenuItemId;
  label: string;
  icon: React.ReactNode;
}

const MENU_GROUPS: MenuItem[][] = [
  [
    { id: "add-files", label: "Add files", icon: <Paperclip size={16} /> },
    { id: "add-images", label: "Add images", icon: <ImageIcon size={16} /> },
  ],
  [
    { id: "mode", label: "Mode", icon: <Wand2 size={16} /> },
    { id: "experts", label: "Experts", icon: <ExpertTabIcon size="md" /> },
    { id: "skills", label: "Skills", icon: <SkillTabIcon size="md" /> },
    { id: "connectors", label: "Connectors", icon: <ConnectorTabIcon size="md" /> },
  ],
  [
    { id: "tools", label: "Tools", icon: <Wrench size={16} /> },
  ],
];

export function InputAddMenu({
  onPickFiles,
  onPickImages,
  onSelectMode,
  onSelectExpert,
  onSelectSkill,
  onNavigateConnectors,
}: InputAddMenuProps) {
  const [open, setOpen] = useState(false);
  const [hoveredItem, setHoveredItem] = useState<MenuItemId | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
   
  const buttonRef = useRef<HTMLButtonElement>(null);
   
  const popoverRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
   
  const itemRefs = useRef(new Map<MenuItemId, HTMLElement>());
  const [popoverPos, setPopoverPos] = useState<{
    left: number;
    top: number;
    maxHeight: number;
    placement: "top" | "bottom";
  } | null>(null);
  const [submenuPos, setSubmenuPos] = useState<{
    left: number;
    top: number;
    maxHeight: number;
  } | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [experts, setExperts] = useState<AgentEntry[]>([]);
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [tools, setTools] = useState<AgentToolDescriptor[]>([]);
  const [dataLoaded, setDataLoaded] = useState(false);

  const loadData = useCallback(async () => {
    if (dataLoaded) return;
    setDataLoaded(true);
    try {
      const [e, s, t] = await Promise.all([
        agentsList().catch(() => [] as AgentEntry[]),
        skillsList().catch(() => [] as SkillInfo[]),
        agentToolsList().catch(() => [] as AgentToolDescriptor[]),
      ]);
      setExperts(e);
      setSkills(s.filter((sk) => sk.enabled));
      setTools(t);
    } catch {
       
    }
  }, [dataLoaded]);

  useEffect(() => {
    if (open && !dataLoaded) loadData();
  }, [open, dataLoaded, loadData]);

  const placePopover = useCallback(() => {
    const anchorEl = buttonRef.current;
    const pop = popoverRef.current;
    if (!anchorEl) return;
    const a = anchorEl.getBoundingClientRect();
    const width = pop?.offsetWidth || 200;
    const container =
      anchorEl.closest<HTMLElement>(".app__body") ?? document.body;
    const containerTop = container.getBoundingClientRect().top;
    const maxHeight = Math.min(
      440,
      getContextViewMaxHeight(window.innerHeight, containerTop),
    );
    if (pop) pop.style.maxHeight = `${maxHeight}px`;
    const height = pop?.offsetHeight || 260;
    const layout = layout2d(
      {
        top: containerTop,
        left: 0,
        width: window.innerWidth,
        height: window.innerHeight - containerTop,
      },
      { width, height },
      { top: a.top, left: a.left, width: a.width, height: a.height },
      {
        anchorAlignment: AnchorAlignment.LEFT,
        anchorPosition: AnchorPosition.BELOW,
      },
    );
    const placement = layout.anchorPosition === AnchorPosition.ABOVE ? "top" : "bottom";
    setPopoverPos((prev) =>
      prev &&
      prev.left === layout.left &&
      prev.top === layout.top &&
      prev.maxHeight === maxHeight &&
      prev.placement === placement
        ? prev
        : { left: layout.left, top: layout.top, maxHeight, placement },
    );
  }, []);

  const placeSubmenu = useCallback(() => {
    const id = hoveredItem;
    if (!id) { setSubmenuPos(null); return; }
    const row = itemRefs.current.get(id);
    if (!row) { setSubmenuPos(null); return; }
    const r = row.getBoundingClientRect();
    const submenu = submenuRef.current;
    const w = submenu?.offsetWidth || 240;
    const container =
      row.closest<HTMLElement>(".app__body") ?? document.body;
    const containerTop = container.getBoundingClientRect().top;
    const maxHeight = Math.min(
      440,
      getContextViewMaxHeight(window.innerHeight, containerTop),
    );
    if (submenu) submenu.style.maxHeight = `${maxHeight}px`;
    const h = submenu?.offsetHeight || 220;
    const layout = layout2d(
      {
        top: containerTop,
        left: 0,
        width: window.innerWidth,
        height: window.innerHeight - containerTop,
      },
      { width: w, height: h },
      { top: r.top, left: r.left, width: r.width, height: r.height },
      {
        anchorAlignment: AnchorAlignment.LEFT,
        anchorAxisAlignment: AnchorAxisAlignment.HORIZONTAL,
        anchorPosition: AnchorPosition.BELOW,
      },
    );
    setSubmenuPos((prev) =>
      prev &&
      prev.left === layout.left &&
      prev.top === layout.top &&
      prev.maxHeight === maxHeight
        ? prev
        : { left: layout.left, top: layout.top, maxHeight },
    );
  }, [hoveredItem]);

  useLayoutEffect(() => {
    if (!open) { setPopoverPos(null); return; }
    placePopover();
  }, [open, placePopover]);

  useLayoutEffect(() => {
    if (!open || !hoveredItem) { setSubmenuPos(null); return; }
    placeSubmenu();
  }, [open, hoveredItem, placeSubmenu]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => { placePopover(); if (hoveredItem) placeSubmenu(); };
     
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onResize, true);
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    if (ro && popoverRef.current) ro.observe(popoverRef.current);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onResize, true);
      ro?.disconnect();
    };
  }, [open, hoveredItem, placePopover, placeSubmenu]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      if (submenuRef.current?.contains(target)) return;
      setOpen(false);
      setHoveredItem(null);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setOpen(false); setHoveredItem(null); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
      if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
    };
  }, []);

  const handleItemEnter = (id: MenuItemId) => {
    if (leaveTimerRef.current) { clearTimeout(leaveTimerRef.current); leaveTimerRef.current = null; }
    if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
     
    if (id === "add-files" || id === "add-images") { setHoveredItem(null); return; }
    hoverTimerRef.current = setTimeout(() => setHoveredItem(id), 150);
  };

  const handleItemLeave = () => {
    if (hoverTimerRef.current) { clearTimeout(hoverTimerRef.current); hoverTimerRef.current = null; }
    leaveTimerRef.current = setTimeout(() => setHoveredItem(null), 200);
  };

  const handleSubmenuEnter = () => {
    if (leaveTimerRef.current) { clearTimeout(leaveTimerRef.current); leaveTimerRef.current = null; }
  };

  const handleSubmenuLeave = () => {
    leaveTimerRef.current = setTimeout(() => setHoveredItem(null), 200);
  };

  const close = () => { setOpen(false); setHoveredItem(null); };

  const handleItemClick = (id: MenuItemId) => {
    if (id === "add-files") { close(); onPickFiles(); return; }
    if (id === "add-images") { close(); onPickImages?.(); }
  };

  const handleSelectMode = (modeId: HomeModeId) => {
    close();
    onSelectMode?.(modeId);
  };

  const handleSelectExpert = (agent: AgentEntry) => {
    close();
    onSelectExpert?.(agent);
  };

  const handleSelectSkill = (name: string) => {
    close();
    onSelectSkill?.(name);
  };

  const handleSelectConnector = () => {
    close();
    onNavigateConnectors?.();
  };

  const renderSubmenu = () => {
    if (!hoveredItem) return null;

    let items: React.ReactNode = null;

    if (hoveredItem === "mode") {
      items = HOME_MODES.map((m) => (
        <button
          key={m.id}
          type="button"
          className="iam-sub-item"
          onClick={() => handleSelectMode(m.id)}
        >
          <m.icon size={14} />
          <span>{m.label}</span>
        </button>
      ));
    }

    if (hoveredItem === "experts") {
      items = experts.length > 0 ? (
        experts.map((e) => (
          <button
            key={e.path || e.name}
            type="button"
            className="iam-sub-item"
            onClick={() => handleSelectExpert(e)}
          >
            <span className="iam-sub-avatar">{(e.name || "?")[0]}</span>
            <span className="iam-sub-text">
              <span className="iam-sub-name">{e.name}</span>
              {e.description && <span className="iam-sub-desc">{e.description.slice(0, 40)}</span>}
            </span>
          </button>
        ))
      ) : (
        <div className="iam-sub-empty">No experts installed</div>
      );
    }

    if (hoveredItem === "skills") {
      items = skills.length > 0 ? (
        skills.map((s) => (
          <button
            key={s.name}
            type="button"
            className="iam-sub-item"
            onClick={() => handleSelectSkill(s.name)}
          >
            <SkillTabIcon size="sm" />
            <span className="iam-sub-text">
              <span className="iam-sub-name">{s.displayName || s.name}</span>
              {s.description && <span className="iam-sub-desc">{s.description.slice(0, 40)}</span>}
            </span>
          </button>
        ))
      ) : (
        <div className="iam-sub-empty">No skills enabled</div>
      );
    }

    if (hoveredItem === "connectors") {
      items = (
        <>
          {CONNECTOR_LIST.slice(0, 8).map((c) => (
            <button
              key={c.id}
              type="button"
              className="iam-sub-item"
              onClick={handleSelectConnector}
            >
              <span className="iam-sub-avatar" style={{ background: c.color || "var(--wb-text-tertiary)" }}>
                {c.name[0]}
              </span>
              <span className="iam-sub-name">{c.name}</span>
            </button>
          ))}
          <button
            type="button"
            className="iam-sub-footer"
            onClick={handleSelectConnector}
          >
            Manage connectors →
          </button>
        </>
      );
    }

    if (hoveredItem === "tools") {

      items = tools.length > 0 ? (
        tools.map((t) => (
          <div
            key={t.name}
            className="iam-sub-item iam-sub-item--readonly"
            title={t.description}
          >
            <span className="iam-sub-avatar" style={{ background: t.source === "pi" ? "var(--wb-accent, #4f46e5)" : "var(--wb-text-tertiary)" }}>
              {t.source === "pi" ? "π" : "OB"}
            </span>
            <span className="iam-sub-text">
              <span className="iam-sub-name">{t.label || t.name}</span>
              <span className="iam-sub-desc">
                {t.piPackageHint ? `${t.piPackageHint}` : "ninide adapter"}
                {t.description ? ` · ${t.description.slice(0, 36)}` : ""}
              </span>
            </span>
          </div>
        ))
      ) : (
        <div className="iam-sub-empty">No tools available</div>
      );
    }

    if (!items) return null;

    return createPortal(
      <div
        ref={submenuRef}
        className="iam-submenu ninide-dropdown dropdown-menu"
        style={
          submenuPos
            ? { position: "fixed", left: submenuPos.left, top: submenuPos.top, maxHeight: submenuPos.maxHeight, right: "auto", bottom: "auto" }
            : { position: "fixed", visibility: "hidden" }
        }
        data-placement={submenuPos ? "fixed" : "measuring"}
        data-ready={submenuPos ? "true" : "false"}
        onMouseEnter={handleSubmenuEnter}
        onMouseLeave={handleSubmenuLeave}
      >
        <div className="iam-submenu__scroll">{items}</div>
      </div>,
      document.body,
    );
  };

  return (
    <div className="iam-wrap" ref={containerRef}>
      <DropdownMenu
        open={open}
        onOpenChange={setOpen}
        onClose={() => setOpen(false)}
        trigger={
          <button
            ref={buttonRef}
            className="wb-composer__add"
            aria-label="Add"
            aria-haspopup="menu"
            aria-expanded={open}
            title="Add files, mode, experts, skills, or connectors"
          >
            <AddIcon size="md" />
          </button>
        }
        className="iam-popover"
        preferredPosition="above"
        align="left"
        role="menu"
        ariaLabel="Add"
        menuRef={popoverRef}
      >
          {MENU_GROUPS.map((group, gi) => (
            <div key={gi}>
              {gi > 0 && <div className="iam-divider" />}
              <div className="iam-group">
                {group.map((item) => (
                  <div
                    key={item.id}
                    ref={(node) => {
                      if (node) itemRefs.current.set(item.id, node);
                      else itemRefs.current.delete(item.id);
                    }}
                    className={
                      "iam-item" + (hoveredItem === item.id ? " iam-item--active" : "")
                    }
                    onMouseEnter={() => handleItemEnter(item.id)}
                    onMouseLeave={handleItemLeave}
                    onClick={() => handleItemClick(item.id)}
                    onKeyDown={(e) => {

                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleItemClick(item.id);
                      }
                    }}

                    tabIndex={0}
                    role="menuitem"
                  >
                    <span className="iam-item__icon">{item.icon}</span>
                    <span className="iam-item__label">{item.label}</span>
                    {item.id !== "add-files" && (
                      <span className="iam-item__chevron">
                        <ChevronRight size={14} strokeWidth={1.5} />
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
      </DropdownMenu>
      {open && renderSubmenu()}
    </div>
  );
}
