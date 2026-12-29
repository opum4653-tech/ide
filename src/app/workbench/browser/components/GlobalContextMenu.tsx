/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import * as RadixDropdownMenu from "@radix-ui/react-dropdown-menu";
import { CommandMenuItem } from "@app/keybinding/react";
import { invoke } from "@app/platform/electronApi";

type CapturedTarget =
  | {
      kind: "input";
      el: HTMLInputElement | HTMLTextAreaElement;
      start: number;
      end: number;
    }
  | {
      kind: "contenteditable";
      el: HTMLElement;
      range: Range | null;
      selectedText: string;
    }
  | {
      kind: "readonly";
      containerEl: HTMLElement | null;
      selectedText: string;
      messageText: string;
    };

type ContextMenuState = {
  x: number;
  y: number;
  mode: "editable" | "readonly";
  hasSelection: boolean;
  canSelectAll: boolean;
  hasMessageBlock: boolean;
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

function findReadableMessageContainer(target: Element | null): HTMLElement | null {
  if (!target) return null;
  const match = target.closest(
    "[data-msg-id], .msg, .turn-error-card, .chat-card__prose, .markdown-body",
  );
  return match instanceof HTMLElement ? match : null;
}

function writeClipboard(text: string): void {
  if (!text) return;
  void invoke("clipboard:write-text", text).catch(() => {
    void navigator.clipboard?.writeText?.(text).catch(() => undefined);
  });
}

async function readClipboard(): Promise<string> {
  try {
    const viaIpc = await invoke<string>("clipboard:read-text");
    if (typeof viaIpc === "string") return viaIpc;
  } catch {
    // Fallback to browser clipboard API when IPC bridge is mocked or unavailable
  }
  try {
    return (await navigator.clipboard?.readText?.()) ?? "";
  } catch {
    return "";
  }
}

export function GlobalContextMenu() {
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [recordingCommandId, setRecordingCommandId] = useState<string | null>(null);
  const capturedRef = useRef<CapturedTarget | null>(null);

  useEffect(() => {
    const openMenu = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("[data-app-native-context-menu], .monaco-editor")) return;

      const editableTarget = findEditableTarget(target);
      const selection = window.getSelection();
      const domSelected = selection?.toString() ?? "";

      if (editableTarget instanceof HTMLInputElement || editableTarget instanceof HTMLTextAreaElement) {
        const start = editableTarget.selectionStart ?? editableTarget.value.length;
        const end = editableTarget.selectionEnd ?? start;
        capturedRef.current = { kind: "input", el: editableTarget, start, end };
        event.preventDefault();
        setMenu({
          x: event.clientX,
          y: event.clientY,
          mode: "editable",
          hasSelection: end > start,
          canSelectAll: editableTarget.value.length > 0,
          hasMessageBlock: false,
        });
        return;
      }

      if (editableTarget) {
        const range =
          selection && selection.rangeCount > 0 && selection.containsNode(editableTarget, true)
            ? selection.getRangeAt(0).cloneRange()
            : null;
        capturedRef.current = {
          kind: "contenteditable",
          el: editableTarget,
          range,
          selectedText: domSelected,
        };
        event.preventDefault();
        setMenu({
          x: event.clientX,
          y: event.clientY,
          mode: "editable",
          hasSelection: domSelected.length > 0,
          canSelectAll: (editableTarget.textContent ?? "").length > 0,
          hasMessageBlock: false,
        });
        return;
      }

      const messageContainer = findReadableMessageContainer(target);
      const hasDomSelection = domSelected.trim().length > 0;
      const messageText = messageContainer?.innerText?.trim() ?? "";

      event.preventDefault();
      if (!hasDomSelection && !messageText) {
        capturedRef.current = null;
        setMenu(null);
        return;
      }

      capturedRef.current = {
        kind: "readonly",
        containerEl: messageContainer,
        selectedText: domSelected,
        messageText,
      };
      setMenu({
        x: event.clientX,
        y: event.clientY,
        mode: "readonly",
        hasSelection: hasDomSelection,
        canSelectAll: Boolean(messageText || document.body.innerText.trim()),
        hasMessageBlock: messageText.length > 0,
      });
    };

    document.addEventListener("contextmenu", openMenu);
    return () => {
      document.removeEventListener("contextmenu", openMenu);
    };
  }, []);

  if (!menu) return null;

  const restoreCapturedFocus = (): CapturedTarget | null => {
    const captured = capturedRef.current;
    if (!captured) return null;
    if (captured.kind === "input") {
      captured.el.focus({ preventScroll: true });
      try {
        captured.el.setSelectionRange(captured.start, captured.end);
      } catch {
        // Some input types may reject setSelectionRange; ignore safely.
      }
    } else if (captured.kind === "contenteditable") {
      captured.el.focus({ preventScroll: true });
      if (captured.range) {
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(captured.range);
      }
    }
    return captured;
  };

  const replaceInputSelection = (
    el: HTMLInputElement | HTMLTextAreaElement,
    start: number,
    end: number,
    text: string,
  ) => {
    el.focus({ preventScroll: true });
    el.setRangeText(text, start, end, "end");
    el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: text.length > 0 ? "insertFromPaste" : "deleteContentBackward", data: text || null }));
  };

  const runEditableCommand = (command: "undo" | "redo" | "cut" | "copy" | "paste" | "selectAll") => {
    setMenu(null);
    const captured = restoreCapturedFocus();
    if (!captured) return;

    if (command === "paste") {
      void readClipboard().then((text) => {
        if (typeof text !== "string" || text.length === 0) return;
        if (captured.kind === "input") {
          replaceInputSelection(captured.el, captured.start, captured.end, text);
        } else if (captured.kind === "contenteditable") {
          captured.el.focus({ preventScroll: true });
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
            captured.el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste", data: text }));
          }
        }
      });
      return;
    }

    if (command === "copy") {
      if (captured.kind === "input") {
        writeClipboard(captured.el.value.slice(captured.start, captured.end));
      } else if (captured.kind === "contenteditable") {
        writeClipboard(captured.selectedText);
      }
      return;
    }

    if (command === "cut") {
      if (captured.kind === "input" && captured.end > captured.start) {
        writeClipboard(captured.el.value.slice(captured.start, captured.end));
        replaceInputSelection(captured.el, captured.start, captured.end, "");
      } else if (captured.kind === "contenteditable" && captured.selectedText) {
        writeClipboard(captured.selectedText);
        const sel = window.getSelection();
        if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
          const range = sel.getRangeAt(0);
          const container = range.commonAncestorContainer;
          range.deleteContents();
          range.collapse(true);
          sel.removeAllRanges();
          sel.addRange(range);
          const targetEl = container instanceof HTMLElement ? container : container.parentElement;
          targetEl?.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteByCut" }));
        }
      }
      return;
    }

    if (command === "selectAll") {
      if (captured.kind === "input") {
        captured.el.focus({ preventScroll: true });
        captured.el.select();
      } else if (captured.kind === "contenteditable") {
        captured.el.focus({ preventScroll: true });
        const range = document.createRange();
        range.selectNodeContents(captured.el);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      return;
    }

    void invoke("window:edit", command).catch(() => undefined);
  };

  const runReadOnlyCommand = (command: "copy" | "copyMessage" | "selectAll") => {
    const captured = capturedRef.current;
    setMenu(null);
    if (!captured || captured.kind !== "readonly") return;
    if (command === "copy") {
      writeClipboard(captured.selectedText);
      return;
    }
    if (command === "copyMessage") {
      writeClipboard(captured.messageText);
      return;
    }
    const selection = window.getSelection();
    if (!selection) return;
    if (captured.containerEl) {
      const range = document.createRange();
      range.selectNodeContents(captured.containerEl);
      selection.removeAllRanges();
      selection.addRange(range);
    } else {
      window.getSelection()?.selectAllChildren(document.body);
    }
  };

  return (
    <RadixDropdownMenu.Root
      open={Boolean(menu)}
      modal={false}
      onOpenChange={(open) => {
        if (!open) {
          setRecordingCommandId(null);
          setMenu(null);
        }
      }}
    >
      <RadixDropdownMenu.Trigger asChild>
        <span
          aria-hidden="true"
          style={{
            position: "fixed",
            left: menu.x,
            top: menu.y,
            width: 0,
            height: 0,
            pointerEvents: "none",
          }}
        />
      </RadixDropdownMenu.Trigger>
      <RadixDropdownMenu.Portal>
        <RadixDropdownMenu.Content
          className={
            "app-dropdown global-context-menu" +
            (recordingCommandId ? " app-dropdown--recording" : "")
          }
          align="start"
          side="bottom"
          sideOffset={0}
          avoidCollisions
          collisionPadding={8}
          sticky="always"
          aria-label={menu.mode === "editable" ? "Editor actions" : "Context actions"}
          aria-labelledby={undefined}
          onEscapeKeyDown={(e) => {
            if (recordingCommandId) e.preventDefault();
          }}
          onMouseDown={(e) => {
            if (!recordingCommandId) e.preventDefault();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            restoreCapturedFocus();
          }}
        >
          {menu.mode === "editable" ? (
            <>
              <CommandMenuItem
                ActionElement={RadixDropdownMenu.Item}
                commandId="undo"
                label="Undo"
                recording={recordingCommandId === "undo"}
                onStartRecord={() => setRecordingCommandId("undo")}
                onStopRecord={() => setRecordingCommandId(null)}
                onSelect={() => runEditableCommand("undo")}
              />
              <CommandMenuItem
                ActionElement={RadixDropdownMenu.Item}
                commandId="redo"
                label="Redo"
                recording={recordingCommandId === "redo"}
                onStartRecord={() => setRecordingCommandId("redo")}
                onStopRecord={() => setRecordingCommandId(null)}
                onSelect={() => runEditableCommand("redo")}
              />
              <RadixDropdownMenu.Separator className="app-dropdown__divider" />
              <CommandMenuItem
                ActionElement={RadixDropdownMenu.Item}
                commandId="editor.action.clipboardCutAction"
                label="Cut"
                disabled={!menu.hasSelection}
                recording={recordingCommandId === "editor.action.clipboardCutAction"}
                onStartRecord={() => setRecordingCommandId("editor.action.clipboardCutAction")}
                onStopRecord={() => setRecordingCommandId(null)}
                onSelect={() => runEditableCommand("cut")}
              />
              <CommandMenuItem
                ActionElement={RadixDropdownMenu.Item}
                commandId="editor.action.clipboardCopyAction"
                label="Copy"
                disabled={!menu.hasSelection}
                recording={recordingCommandId === "editor.action.clipboardCopyAction"}
                onStartRecord={() => setRecordingCommandId("editor.action.clipboardCopyAction")}
                onStopRecord={() => setRecordingCommandId(null)}
                onSelect={() => runEditableCommand("copy")}
              />
              <CommandMenuItem
                ActionElement={RadixDropdownMenu.Item}
                commandId="editor.action.clipboardPasteAction"
                label="Paste"
                recording={recordingCommandId === "editor.action.clipboardPasteAction"}
                onStartRecord={() => setRecordingCommandId("editor.action.clipboardPasteAction")}
                onStopRecord={() => setRecordingCommandId(null)}
                onSelect={() => runEditableCommand("paste")}
              />
              <RadixDropdownMenu.Separator className="app-dropdown__divider" />
              <CommandMenuItem
                ActionElement={RadixDropdownMenu.Item}
                commandId="editor.action.selectAll"
                label="Select All"
                disabled={!menu.canSelectAll}
                recording={recordingCommandId === "editor.action.selectAll"}
                onStartRecord={() => setRecordingCommandId("editor.action.selectAll")}
                onStopRecord={() => setRecordingCommandId(null)}
                onSelect={() => runEditableCommand("selectAll")}
              />
            </>
          ) : (
            <>
              {menu.hasSelection && (
                <CommandMenuItem
                  ActionElement={RadixDropdownMenu.Item}
                  commandId="editor.action.clipboardCopyAction"
                  label="Copy"
                  recording={recordingCommandId === "editor.action.clipboardCopyAction"}
                  onStartRecord={() => setRecordingCommandId("editor.action.clipboardCopyAction")}
                  onStopRecord={() => setRecordingCommandId(null)}
                  onSelect={() => runReadOnlyCommand("copy")}
                />
              )}
              {menu.hasMessageBlock && (
                <CommandMenuItem
                  ActionElement={RadixDropdownMenu.Item}
                  commandId={menu.hasSelection ? "editor.action.copyMessage" : "editor.action.clipboardCopyAction"}
                  label={menu.hasSelection ? "Copy All" : "Copy"}
                  recording={
                    recordingCommandId ===
                    (menu.hasSelection ? "editor.action.copyMessage" : "editor.action.clipboardCopyAction")
                  }
                  onStartRecord={() =>
                    setRecordingCommandId(
                      menu.hasSelection ? "editor.action.copyMessage" : "editor.action.clipboardCopyAction",
                    )
                  }
                  onStopRecord={() => setRecordingCommandId(null)}
                  onSelect={() => runReadOnlyCommand("copyMessage")}
                />
              )}
              {(menu.hasSelection || menu.hasMessageBlock) && (
                <RadixDropdownMenu.Separator className="app-dropdown__divider" />
              )}
              <CommandMenuItem
                ActionElement={RadixDropdownMenu.Item}
                commandId="editor.action.selectAll"
                label="Select All"
                disabled={!menu.canSelectAll}
                recording={recordingCommandId === "editor.action.selectAll"}
                onStartRecord={() => setRecordingCommandId("editor.action.selectAll")}
                onStopRecord={() => setRecordingCommandId(null)}
                onSelect={() => runReadOnlyCommand("selectAll")}
              />
            </>
          )}
        </RadixDropdownMenu.Content>
      </RadixDropdownMenu.Portal>
    </RadixDropdownMenu.Root>
  );
}
