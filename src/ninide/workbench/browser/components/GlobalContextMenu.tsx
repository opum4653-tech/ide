/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";

import { invoke } from "@ninide/platform/electron-api";

type ContextMenuState = {
  x: number;
  y: number;
  editable: boolean;
  hasSelection: boolean;
};

function findEditableTarget(
  element: Element | null,
): HTMLInputElement | HTMLTextAreaElement | HTMLElement | null {
  if (!element) return null;
  const inputOrTextarea = element.closest("input, textarea");
  if (inputOrTextarea instanceof HTMLInputElement) {
    const nonTextTypes = new Set([
      "button",
      "checkbox",
      "color",
      "file",
      "hidden",
      "image",
      "radio",
      "range",
      "reset",
      "submit",
    ]);
    return nonTextTypes.has(inputOrTextarea.type.toLowerCase()) ? null : inputOrTextarea;
  }
  if (inputOrTextarea instanceof HTMLTextAreaElement) {
    return inputOrTextarea;
  }
  const editableHost = element.closest(
    "[contenteditable='true'], [contenteditable=''], [contenteditable='plaintext-only']",
  );
  if (editableHost instanceof HTMLElement && editableHost.isContentEditable) {
    return editableHost;
  }
  return null;
}

function selectedText(): string {
  const selection = window.getSelection();
  return selection?.toString() ?? "";
}

function selectionContainsTarget(target: Element | null): boolean {
  if (!target) return false;
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0 || selection.toString().length === 0) {
    return false;
  }
  return selection.containsNode(target, true);
}

function getActiveEditable(): HTMLInputElement | HTMLTextAreaElement | HTMLElement | null {
  const active = document.activeElement;
  return findEditableTarget(active);
}

export function GlobalContextMenu() {
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const openMenu = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("[data-ninide-native-context-menu], .monaco-editor")) return;

      const editableTarget = findEditableTarget(target);
      const editable = Boolean(editableTarget);
      const hasSelection = selectionContainsTarget(target);

      event.preventDefault();
      if (!editable && !hasSelection) {
        setMenu(null);
        return;
      }

      setMenu({
        x: Math.min(event.clientX, window.innerWidth - 220),
        y: Math.min(event.clientY, window.innerHeight - 220),
        editable,
        hasSelection: selectedText().length > 0,
      });
    };

    const closeMenu = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      setMenu(null);
    };
    const closeOnKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };

    document.addEventListener("contextmenu", openMenu);
    document.addEventListener("pointerdown", closeMenu, true);
    document.addEventListener("keydown", closeOnKey, true);
    return () => {
      document.removeEventListener("contextmenu", openMenu);
      document.removeEventListener("pointerdown", closeMenu, true);
      document.removeEventListener("keydown", closeOnKey, true);
    };
  }, []);

  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [menu]);

  if (!menu) return null;

  const runEdit = (command: "undo" | "redo" | "cut" | "copy" | "paste" | "selectAll") => {
    setMenu(null);
    const target = getActiveEditable();
    if (command === "paste") {
      void invoke<string>("clipboard:read-text")
        .then((text) => {
          if (!target) return;
          if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
            const start = target.selectionStart ?? target.value.length;
            const end = target.selectionEnd ?? start;
            target.focus();
            target.setRangeText(text, start, end, "end");
            target.dispatchEvent(new Event("input", { bubbles: true }));
          } else {
            target.focus();
            document.execCommand("insertText", false, text);
          }
        })
        .catch(() => undefined);
      return;
    }
    if (command === "copy") {
      const text = selectedText();
      if (text) {
        void invoke("clipboard:write-text", text).catch(() => undefined);
      }
    }
    target?.focus();
    try {
      document.execCommand(command);
    } catch {
      // The browser owns unavailable edit commands; keep the menu action non-destructive.
    }
  };

  const selectAll = () => {
    setMenu(null);
    const target = getActiveEditable();
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      target.focus();
      target.select();
    } else if (target?.isContentEditable) {
      target.focus();
      const range = document.createRange();
      range.selectNodeContents(target);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
    } else {
      document.execCommand("selectAll");
    }
  };

  return (
    <div
      ref={menuRef}
      className="global-context-menu"
      role="menu"
      aria-label="Text actions"
      style={{ left: menu.x, top: menu.y }}
    >
      <button type="button" role="menuitem" onClick={() => runEdit("undo")} disabled={!menu.editable}>
        <span>Undo</span><kbd>Ctrl+Z</kbd>
      </button>
      <button type="button" role="menuitem" onClick={() => runEdit("redo")} disabled={!menu.editable}>
        <span>Redo</span><kbd>Ctrl+Y</kbd>
      </button>
      <div className="global-context-menu__separator" />
      <button type="button" role="menuitem" onClick={() => runEdit("cut")} disabled={!menu.editable || !menu.hasSelection}>
        <span>Cut</span><kbd>Ctrl+X</kbd>
      </button>
      <button type="button" role="menuitem" onClick={() => runEdit("copy")} disabled={!menu.hasSelection}>
        <span>Copy</span><kbd>Ctrl+C</kbd>
      </button>
      <button type="button" role="menuitem" onClick={() => runEdit("paste")} disabled={!menu.editable}>
        <span>Paste</span><kbd>Ctrl+V</kbd>
      </button>
      <div className="global-context-menu__separator" />
      <button type="button" role="menuitem" onClick={selectAll}>
        <span>Select All</span><kbd>Ctrl+A</kbd>
      </button>
    </div>
  );
}
