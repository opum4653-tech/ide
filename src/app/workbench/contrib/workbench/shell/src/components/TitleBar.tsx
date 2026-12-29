/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ArrowLeft, ArrowRight, Menu } from "lucide-react";
import logoMarkUrl from "@/assets/appLogo.svg";
import { getCurrentWindow, invoke, openOne } from "@app/platform/electronApi";
import { ninsorAgentCreateWorkspace, ninsorAgentListWorkspaces } from "@app/contract/ninsorAgentClient";
import { useSessionsStore } from "@/stores/sessionsStore";
import {
  AnchorAlignment,
  AnchorPosition,
  getContextViewMaxHeight,
  layout2d,
} from "@app/base/layout";
import {
  useCommandHandler,
} from "@app/keybinding";
import { CommandMenuItem } from "@app/keybinding/react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";

interface MenuItem {
  id: string;
  commandId?: string;
  label?: string;
  type?: "separator";
  action?: "minimize" | "maximize" | "close";
  fileAction?:
    | "newChat"
    | "openFile"
    | "openFolder"
    | "addFolder"
    | "closeFolder"
    | "openSettings"
    | "toggleDevTools"
    | "exit";
  edit?: "undo" | "redo" | "cut" | "copy" | "paste" | "selectAll" | "find";
}
const MENUS: Record<"File" | "Edit" | "Window" | "Help", MenuItem[]> = {
  File: [
    { id: "newChat", commandId: "workbench.action.newChat", label: "New Chat", fileAction: "newChat" },
    { id: "sep-file-1", type: "separator" },
    { id: "openFile", commandId: "workbench.action.files.openFile", label: "Open File...", fileAction: "openFile" },
    { id: "openFolder", commandId: "workbench.action.files.openFolder", label: "Open Folder...", fileAction: "openFolder" },
    { id: "addFolder", commandId: "workbench.action.addRootFolder", label: "Add Folder to Workspace...", fileAction: "addFolder" },
    { id: "sep-file-2", type: "separator" },
    { id: "settings", commandId: "workbench.action.openSettings", label: "Settings", fileAction: "openSettings" },
    { id: "sep-file-3", type: "separator" },
    { id: "closeWindow", commandId: "workbench.action.closeWindow", label: "Close Window", action: "close" },
    { id: "exit", commandId: "workbench.action.quit", label: "Exit", fileAction: "exit" },
  ],
  Edit: [
    { id: "undo", commandId: "undo", label: "Undo", edit: "undo" },
    { id: "redo", commandId: "redo", label: "Redo", edit: "redo" },
    { id: "sep-edit-1", type: "separator" },
    { id: "cut", commandId: "editor.action.clipboardCutAction", label: "Cut", edit: "cut" },
    { id: "copy", commandId: "editor.action.clipboardCopyAction", label: "Copy", edit: "copy" },
    { id: "paste", commandId: "editor.action.clipboardPasteAction", label: "Paste", edit: "paste" },
    { id: "sep-edit-2", type: "separator" },
    { id: "find", commandId: "actions.find", label: "Find", edit: "find" },
    { id: "sep-edit-3", type: "separator" },
    { id: "selectAll", commandId: "editor.action.selectAll", label: "Select All", edit: "selectAll" },
  ],
  Window: [
    { id: "minimize", commandId: "workbench.action.minimizeWindow", label: "Minimize", action: "minimize" },
    { id: "maximize", commandId: "workbench.action.toggleMaximizeWindow", label: "Maximize", action: "maximize" },
    { id: "close", commandId: "workbench.action.windowClose", label: "Close", action: "close" },
  ],
  Help: [
    { id: "devtools", commandId: "workbench.action.toggleDevTools", label: "Toggle Developer Tools", fileAction: "toggleDevTools" },
  ],
};
type MenuName = keyof typeof MENUS;

async function win(action: "minimize" | "maximize" | "close") {
  try {
    const w = getCurrentWindow();
    if (action === "minimize") void w.minimize();
    else if (action === "maximize") void w.toggleMaximize();
    else void w.close();
  } catch {
     
  }
}

function isEditableElement(element: Element | null): element is HTMLTextAreaElement | HTMLInputElement {
  return element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement;
}

function insertTextAtFocus(text: string, preferredElement?: HTMLTextAreaElement | HTMLInputElement | null) {
  const el = preferredElement ?? (isEditableElement(document.activeElement) ? document.activeElement : null);
  if (!el || (el.tagName !== "TEXTAREA" && el.tagName !== "INPUT")) {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const range = sel.getRangeAt(0);
      range.deleteContents();
      const textNode = document.createTextNode(text);
      range.insertNode(textNode);
      range.setStartAfter(textNode);
      range.collapse(true);
      sel.removeAllRanges();
      sel.addRange(range);
      document.activeElement?.dispatchEvent(
        new InputEvent("input", { bubbles: true, inputType: "insertFromPaste", data: text }),
      );
    }
    return;
  }
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  el.focus();
  el.setRangeText(text, start, end, "end");
  el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste", data: text }));
}

export function TitleBar({
  onPlaceholder,
  onGoHome,
  onNewSession,
  onSelectWorkspace,
  onCloseFolder,
  hasOpenFolder = false,
  onOpenSettings,
  onOpenSearch,
  canNavigateBack,
  canNavigateForward,
  onNavigateBack,
  onNavigateForward,
  actions,
  minimal = false,
}: {
  onPlaceholder: (label: string) => void;
  onGoHome?: () => void;
  onNewSession?: () => void;
  onSelectWorkspace?: (cwd: string) => void;
  onCloseFolder?: () => void;
  hasOpenFolder?: boolean;
  onOpenSettings?: () => void;
  onOpenSearch?: () => void;
  canNavigateBack?: boolean;
  canNavigateForward?: boolean;
  onNavigateBack?: () => void;
  onNavigateForward?: () => void;
  actions?: ReactNode;
  minimal?: boolean;
}) {
  const [openMenu, setOpenMenu] = useState<MenuName | null>(null);
  const [compactMenu, setCompactMenu] = useState(false);
  const [compactOpen, setCompactOpen] = useState(false);
  const [recordingCommandId, setRecordingCommandId] = useState<string | null>(null);
  const [menuPosition, setMenuPosition] = useState<{
    left: number;
    top: number;
    maxHeight: number;
  } | null>(null);
  const titlebarRef = useRef<HTMLDivElement>(null);
  const compactBtnRef = useRef<HTMLButtonElement>(null);
  const compactMenuRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRefs = useRef<Partial<Record<MenuName, HTMLButtonElement | null>>>({});
  const menuItemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    const el = titlebarRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = (width: number) => {
      const next = width > 0 && width < 680;
      setCompactMenu(next);
      if (!next) setCompactOpen(false);
    };
    update(el.getBoundingClientRect().width);
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) update(entry.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const rememberEditable = (event: FocusEvent) => {
      if (isEditableElement(event.target as Element | null)) {
        (window as Window & { __appLastEditable?: HTMLTextAreaElement | HTMLInputElement }).__appLastEditable = event.target as HTMLTextAreaElement | HTMLInputElement;
      }
    };
    document.addEventListener("focusin", rememberEditable, true);
    return () => document.removeEventListener("focusin", rememberEditable, true);
  }, []);

  useLayoutEffect(() => {
    if (!openMenu) {
      setMenuPosition(null);
      return;
    }

    const trigger = triggerRefs.current[openMenu];
    const menu = menuRef.current;
    if (!trigger || !menu) return;

    const positionMenu = () => {
      const triggerRect = trigger.getBoundingClientRect();
      const container =
        trigger.closest<HTMLElement>(".app") ?? document.body;
      const containerTop = container.getBoundingClientRect().top;
      const maxHeight = Math.min(
        440,
        getContextViewMaxHeight(window.innerHeight, containerTop),
      );
      menu.style.maxHeight = `${maxHeight}px`;
      const menuRect = menu.getBoundingClientRect();
      const position = layout2d(
        {
          top: containerTop,
          left: 0,
          width: window.innerWidth,
          height: window.innerHeight - containerTop,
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

      setMenuPosition({ left: position.left, top: position.top, maxHeight });
    };

    positionMenu();
    window.addEventListener("resize", positionMenu);
    window.addEventListener("scroll", positionMenu, true);
    return () => {
      window.removeEventListener("resize", positionMenu);
      window.removeEventListener("scroll", positionMenu, true);
    };
  }, [openMenu]);

  useEffect(() => {
    setRecordingCommandId(null);
  }, [openMenu, compactOpen]);

  useEffect(() => {
    if (!openMenu && !compactOpen) return;
    menuItemRefs.current[0]?.focus({ preventScroll: true });
  }, [openMenu, compactOpen]);

  useEffect(() => {
    if (!openMenu && !compactOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (
        menuRef.current?.contains(target) ||
        compactMenuRef.current?.contains(target) ||
        compactBtnRef.current?.contains(target) ||
        (openMenu && triggerRefs.current[openMenu]?.contains(target))
      ) {
        return;
      }
      setRecordingCommandId(null);
      setOpenMenu(null);
      setCompactOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || recordingCommandId !== null) return;
      event.preventDefault();
      setOpenMenu(null);
      setCompactOpen(false);
      if (compactMenu) compactBtnRef.current?.focus();
      else if (openMenu) triggerRefs.current[openMenu]?.focus();
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [openMenu, compactOpen, compactMenu, recordingCommandId]);

  const getMenuItems = (name: MenuName): MenuItem[] => {
    if (name !== "File") return MENUS[name];
    if (!hasOpenFolder) return MENUS.File;
    const items = [...MENUS.File];
    const targetIndex = items.findIndex((i) => i.id === "addFolder");
    const closeFolderItem: MenuItem = {
      id: "closeFolder",
      commandId: "workbench.action.closeFolder",
      label: "Close Folder",
      fileAction: "closeFolder",
    };
    if (targetIndex !== -1) {
      items.splice(targetIndex + 1, 0, closeFolderItem);
    } else {
      items.push(closeFolderItem);
    }
    return items;
  };

  const runItem = (item: MenuItem) => {
    if (item.type === "separator") return;
    if (item.action) {
      win(item.action);
      return;
    }
    if (item.fileAction) {
      switch (item.fileAction) {
        case "newChat":
          onNewSession?.();
          return;
        case "openFile":
          void openOne({ title: "Open File" }).then((picked) => {
            if (!picked) return;
            window.dispatchEvent(new CustomEvent("app:open-file", { detail: { path: picked } }));
          });
          return;
        case "openFolder":
          void openOne({ directory: true, title: "Open Folder" }).then(async (picked) => {
            if (!picked) return;
            await ninsorAgentCreateWorkspace(picked).catch(() => null);
            const ws = await ninsorAgentListWorkspaces().catch(() => null);
            if (ws) useSessionsStore.getState().setWorkspaces(ws);
            useSessionsStore.getState().setExpanded(picked, true);
            onSelectWorkspace?.(picked);
          });
          return;
        case "addFolder":
          void openOne({ directory: true, title: "Add Folder to Workspace" }).then(async (picked) => {
            if (!picked) return;
            await ninsorAgentCreateWorkspace(picked).catch(() => null);
            const ws = await ninsorAgentListWorkspaces().catch(() => null);
            if (ws) useSessionsStore.getState().setWorkspaces(ws);
            useSessionsStore.getState().setExpanded(picked, true);
          });
          return;
        case "closeFolder":
          onCloseFolder?.();
          return;
        case "openSettings":
          onOpenSettings?.();
          return;
        case "toggleDevTools":
          void invoke("debug:toggle-devtools").catch(() => {});
          return;
        case "exit":
          void invoke("app:quit").catch(() => win("close"));
          return;
      }
    }
    if (item.edit) {
      if (item.edit === "find") {
        onOpenSearch?.();
        return;
      }
      const target = isEditableElement(document.activeElement)
        ? document.activeElement
        : (window as Window & { __appLastEditable?: HTMLTextAreaElement | HTMLInputElement }).__appLastEditable;
      if (item.edit === "paste") {
        invoke<string>("clipboard:read-text")
          .catch(() => navigator.clipboard?.readText() ?? "")
          .then((text) => insertTextAtFocus(text, target))
          .catch(() => {
            console.error("Unable to read clipboard for Edit → Paste");
          });
      } else if (item.edit === "copy") {
        const selected = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
          ? target.value.slice(target.selectionStart ?? 0, target.selectionEnd ?? 0)
          : window.getSelection()?.toString() ?? "";
        if (selected) {
          void (navigator.clipboard?.writeText(selected).catch(() => invoke("clipboard:write-text", selected)));
        }
      } else if (item.edit === "cut") {
        target?.focus();
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
          const start = target.selectionStart ?? 0;
          const end = target.selectionEnd ?? 0;
          if (end > start) {
            const selected = target.value.slice(start, end);
            void (navigator.clipboard?.writeText(selected).catch(() => invoke("clipboard:write-text", selected)));
            target.setRangeText("", start, end, "end");
            target.dispatchEvent(new Event("input", { bubbles: true }));
          }
        } else {
          const sel = window.getSelection();
          const selected = sel?.toString() ?? "";
          if (sel && sel.rangeCount > 0 && selected) {
            void (navigator.clipboard?.writeText(selected).catch(() => invoke("clipboard:write-text", selected)));
            const range = sel.getRangeAt(0);
            const container = range.commonAncestorContainer;
            range.deleteContents();
            range.collapse(true);
            const targetEl = container instanceof HTMLElement ? container : container.parentElement;
            targetEl?.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteByCut" }));
          }
        }
      } else if (item.edit === "selectAll") {
        if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
          target.focus();
          target.select();
        } else {
          window.getSelection()?.selectAllChildren(document.body);
        }
      } else {
        target?.focus();
        void invoke("window:edit", item.edit).catch((error) => {
          console.error(`Unable to run Edit → ${item.label ?? item.id}`, error);
        });
      }
      return;
    }
    onPlaceholder(item.label ?? item.id);
  };

  const handleMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (recordingCommandId !== null) return;
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
    if (items.length === 0) return;

    const activeIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    let nextIndex: number | null = null;
    if (event.key === "ArrowDown") nextIndex = activeIndex < 0 ? 0 : (activeIndex + 1) % items.length;
    else if (event.key === "ArrowUp") nextIndex = activeIndex < 0 ? items.length - 1 : (activeIndex - 1 + items.length) % items.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = items.length - 1;
    if (nextIndex === null) return;

    event.preventDefault();
    items[nextIndex]?.focus();
  };

  useCommandHandler("workbench.action.newChat", minimal ? undefined : () => { onNewSession?.(); });
  useCommandHandler("workbench.action.files.openFile", minimal ? undefined : () => { runItem({ id: "openFile", fileAction: "openFile" }); });
  useCommandHandler("workbench.action.files.openFolder", minimal ? undefined : () => { runItem({ id: "openFolder", fileAction: "openFolder" }); });
  useCommandHandler("workbench.action.addRootFolder", minimal ? undefined : () => { runItem({ id: "addFolder", fileAction: "addFolder" }); });
  useCommandHandler("workbench.action.closeFolder", minimal || !hasOpenFolder ? undefined : () => { onCloseFolder?.(); });
  useCommandHandler("workbench.action.openSettings", minimal ? undefined : () => { onOpenSettings?.(); });
  useCommandHandler("workbench.action.closeWindow", minimal ? undefined : () => { win("close"); });
  useCommandHandler("workbench.action.quit", minimal ? undefined : () => { void invoke("app:quit").catch(() => win("close")); });
  useCommandHandler("undo", minimal ? undefined : () => { runItem({ id: "undo", edit: "undo" }); });
  useCommandHandler("redo", minimal ? undefined : () => { runItem({ id: "redo", edit: "redo" }); });
  useCommandHandler("editor.action.clipboardCutAction", minimal ? undefined : () => { runItem({ id: "cut", edit: "cut" }); });
  useCommandHandler("editor.action.clipboardCopyAction", minimal ? undefined : () => { runItem({ id: "copy", edit: "copy" }); });
  useCommandHandler("editor.action.clipboardPasteAction", minimal ? undefined : () => { runItem({ id: "paste", edit: "paste" }); });
  useCommandHandler("actions.find", minimal ? undefined : () => { if (!onOpenSearch) return false; onOpenSearch(); return true; });
  useCommandHandler("editor.action.selectAll", minimal ? undefined : () => { runItem({ id: "selectAll", edit: "selectAll" }); });
  useCommandHandler("workbench.action.minimizeWindow", minimal ? undefined : () => { win("minimize"); });
  useCommandHandler("workbench.action.toggleMaximizeWindow", minimal ? undefined : () => { win("maximize"); });
  useCommandHandler("workbench.action.windowClose", minimal ? undefined : () => { win("close"); });
  useCommandHandler("workbench.action.toggleDevTools", minimal ? undefined : () => { void invoke("debug:toggle-devtools").catch(() => {}); });

  if (minimal) {
    return (
      <div
        ref={titlebarRef}
        className={"titlebar titlebar--minimal" + (compactMenu ? " titlebar--compact" : "")}
        data-app-drag
        data-testid="titlebar-minimal"
      >
        <div
          className="titlebar__menus menubar monaco-dropdown"
          data-app-nodrag
        >
          <button
            type="button"
            className="titlebar__brand"
            data-app-nodrag
            onClick={() => onGoHome?.()}
            aria-label="Home"
            title="Home"
          >
            <img
              src={logoMarkUrl}
              alt=""
              width={18}
              height={18}
              className="titlebar__brand-logo"
              draggable={false}
            />
          </button>
          {/* Reserve exact Home menu slot width so Back/Forward stay fixed across all views */}
          <span
            className="titlebar__menus--placeholder"
            aria-hidden="true"
            data-app-drag
            data-testid="titlebar-menus-placeholder"
          >
            {compactMenu ? (
              <span className="titlebar__menu titlebar__menu--compact" aria-hidden="true" />
            ) : (
              (Object.keys(MENUS) as MenuName[]).map((name) => (
                <span
                  key={name}
                  className="titlebar__menu menubar-menu-button"
                  aria-hidden="true"
                >
                  <span className="menubar-menu-title">{name}</span>
                </span>
              ))
            )}
          </span>
        </div>
        {(onNavigateBack || onNavigateForward) && (
          <div className="titlebar__navigation" data-app-nodrag>
            <button
              type="button"
              className="titlebar__navigation-button"
              aria-label="Go Back"
              title="Go Back"
              disabled={!canNavigateBack}
              onClick={onNavigateBack}
            >
              <ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="titlebar__navigation-button"
              aria-label="Go Forward"
              title="Go Forward"
              disabled={!canNavigateForward}
              onClick={onNavigateForward}
            >
              <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        )}
        <div className="titlebar__spacer" data-app-drag />
      </div>
    );
  }

  return (
    <div
      ref={titlebarRef}
      className={"titlebar" + (compactMenu ? " titlebar--compact" : "")}
      data-app-drag
      onScroll={(e) => {
        e.currentTarget.scrollLeft = 0;
      }}
    >
      <div
        className="titlebar__menus menubar monaco-dropdown"
        data-app-nodrag
      >
        <button
          className="titlebar__brand"
          data-app-nodrag
          onClick={() => onGoHome?.()}
          aria-label="Home"
          title="Home"
        >
          <img
            src={logoMarkUrl}
            alt=""
            width={18}
            height={18}
            className="titlebar__brand-logo"
            draggable={false}
          />
        </button>
        {compactMenu ? (
          <>
            <button
              ref={compactBtnRef}
              type="button"
              className="titlebar__menu titlebar__menu--compact"
              data-testid="titlebar-compact-menu"
              data-app-nodrag
              onClick={(e) => {
                e.stopPropagation();
                setCompactOpen((prev) => !prev);
                setOpenMenu(null);
              }}
              aria-label="Application Menu"
              title="Application Menu"
              aria-haspopup="menu"
              aria-expanded={compactOpen}
            >
              <Menu size={16} strokeWidth={1.5} aria-hidden="true" />
            </button>
            {compactOpen && (
              <div
                ref={compactMenuRef}
                className="app-dropdown app-dropdown--fixed"
                role="menu"
                data-app-nodrag
                style={{
                  left: compactBtnRef.current?.getBoundingClientRect().left ?? 8,
                  top: (compactBtnRef.current?.getBoundingClientRect().bottom ?? 32) + 4,
                  zIndex: 3000,
                }}
              >
                {(Object.keys(MENUS) as MenuName[]).map((name) => (
                  <button
                    key={name}
                    type="button"
                    className="app-dropdown__item"
                    role="menuitem"
                    aria-haspopup="menu"
                    aria-expanded={openMenu === name}
                    onMouseEnter={() => setOpenMenu(name)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenMenu((prev) => (prev === name ? null : name));
                    }}
                  >
                    <span className="app-dropdown__item-label">{name}</span>
                    <span className="app-dropdown__item-meta" aria-hidden="true">›</span>
                  </button>
                ))}
              </div>
            )}
            {compactOpen && openMenu && (
              <div
                id="titlebar-menu-popup"
                ref={menuRef}
                className={
                  "app-dropdown app-dropdown--fixed" +
                  (recordingCommandId ? " app-dropdown--recording" : "")
                }
                role="menu"
                tabIndex={-1}
                aria-labelledby={`titlebar-menu-${openMenu.toLowerCase()}`}
                onKeyDown={handleMenuKeyDown}
                data-app-nodrag
                style={{
                  left: Math.min(
                    (compactBtnRef.current?.getBoundingClientRect().left ?? 8) + 184,
                    Math.max(8, (typeof window !== "undefined" ? window.innerWidth : 400) - 210),
                  ),
                  top: (compactBtnRef.current?.getBoundingClientRect().bottom ?? 32) + 4,
                  zIndex: 3001,
                  maxHeight: "calc(100vh - 48px)",
                  overflowY: "auto",
                }}
              >
                {getMenuItems(openMenu).map((item, index) =>
                  item.type === "separator" ? (
                    <div key={item.id} className="app-dropdown__divider" role="separator" />
                  ) : (
                    <CommandMenuItem
                      key={item.id}
                      commandId={item.commandId ?? item.id}
                      label={item.label ?? item.id}
                      recording={recordingCommandId === (item.commandId ?? item.id)}
                      onStartRecord={() => setRecordingCommandId(item.commandId ?? item.id)}
                      onStopRecord={() => setRecordingCommandId(null)}
                      buttonRef={(element) => { menuItemRefs.current[index] = element; }}
                      onSelect={() => {
                        setRecordingCommandId(null);
                        setOpenMenu(null);
                        setCompactOpen(false);
                        runItem(item);
                      }}
                    />
                  ),
                )}
              </div>
            )}
          </>
        ) : (
          (Object.keys(MENUS) as MenuName[]).map((name) => (
            <button
              key={name}
              type="button"
              id={`titlebar-menu-${name.toLowerCase()}`}
              className="titlebar__menu menubar-menu-button"
              data-app-nodrag
              onClick={(e) => {
                e.stopPropagation();
                setOpenMenu((current) => current === name ? null : name);
              }}
              aria-label={name}
              aria-haspopup="menu"
              aria-expanded={openMenu === name}
              aria-controls="titlebar-menu-popup"
              ref={(element) => { triggerRefs.current[name] = element; }}
            >
              <span className="menubar-menu-title">{name}</span>
            </button>
          ))
        )}
        {openMenu && (
          <div
            id="titlebar-menu-popup"
            ref={menuRef}
            className={
              "app-dropdown app-dropdown--fixed" +
              (recordingCommandId ? " app-dropdown--recording" : "")
            }
            role="menu"
            tabIndex={-1}
            aria-labelledby={`titlebar-menu-${openMenu.toLowerCase()}`}
            onKeyDown={handleMenuKeyDown}
            data-placement="bottom"
            data-ready={menuPosition ? "true" : "false"}
            data-app-nodrag
            style={{
              left: menuPosition?.left ?? 8,
              top: menuPosition?.top ?? 8,
              zIndex: 3000,
              maxHeight: menuPosition?.maxHeight ?? 320,
              maxWidth: "calc(100vw - 16px)",
              overflowY: "auto",
              visibility: menuPosition ? "visible" : "hidden",
            }}
          >
            {getMenuItems(openMenu).map((item, index) =>
              item.type === "separator" ? (
                <div key={item.id} className="app-dropdown__divider" role="separator" />
              ) : (
                <CommandMenuItem
                  key={item.id}
                  commandId={item.commandId ?? item.id}
                  label={item.label ?? item.id}
                  recording={recordingCommandId === (item.commandId ?? item.id)}
                  onStartRecord={() => setRecordingCommandId(item.commandId ?? item.id)}
                  onStopRecord={() => setRecordingCommandId(null)}
                  buttonRef={(element) => { menuItemRefs.current[index] = element; }}
                  onSelect={() => {
                    setRecordingCommandId(null);
                    setOpenMenu(null);
                    runItem(item);
                  }}
                />
              ),
            )}
          </div>
        )}
      </div>

      {onNavigateBack && onNavigateForward && (
        <div className="titlebar__navigation" data-app-nodrag>
          <button
            type="button"
            className="titlebar__navigation-button"
            aria-label="Go Back"
            title="Go Back"
            disabled={!canNavigateBack}
            onClick={onNavigateBack}
          >
            <ArrowLeft size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="titlebar__navigation-button"
            aria-label="Go Forward"
            title="Go Forward"
            disabled={!canNavigateForward}
            onClick={onNavigateForward}
          >
            <ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      )}

      {null}
      <div className="titlebar__spacer" data-app-drag />

      {actions && (
        <div className="titlebar__actions" data-app-nodrag>
          {actions}
        </div>
      )}

    </div>
  );
}
