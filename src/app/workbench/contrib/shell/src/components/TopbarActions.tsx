/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useState, type ReactNode } from "react";
import { save as saveDialog } from "@app/platform/electron-api";
import { DropdownMenu, DropdownMenuDivider } from "@app/ui-primitives";
import {
  MoreDotsIcon,
  PinFilledIcon,
  ArchiveIcon,
  KeyboardIcon,
  EditToolIcon,
  FileTextIcon,
} from "@app/ui-primitives/icons";
import { useSlotComponents } from "@app/ui-runtime/client";
import { useShortcut } from "../controller/useShortcut";
import { useSessionStore } from "@app/ui-state/session-store";
import {
  exportTextFile,
  piSetSessionPinned,
  piSetSessionArchived,
} from "@app/ui-contract/pi-client";
import { buildSessionMarkdown, sanitizeFilename } from "@/lib/files/exportMarkdown";
import { ShortcutHint } from "./ShortcutHint";
import { TOPBAR_ACTION_SHORTCUTS } from "../controller/topbarShortcuts";

interface TopbarActionsProps {
  sessionId: string;
  title: string;
  pinned?: boolean;
  onToast?: (msg: string) => void;
   
  onSessionsChanged?: (patch?: Record<string, unknown>) => void;
   
  statusChip?: ReactNode;
   
  onShowShortcuts?: () => void;
}

export function TopbarActions({
  sessionId,
  title,
  pinned,
  onToast,
  onSessionsChanged,
  statusChip,
  onShowShortcuts,
}: TopbarActionsProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
   
  const [draftOpen, setDraftOpen] = useState(false);
  const draftImpls = useSlotComponents("editor.draft");
  const DraftImpl = draftImpls[0] as
    | React.ComponentType<{
        open: boolean;
        onClose?: () => void;
        onApply?: (md: string) => void;
        onCopy?: (md: string) => void;
        initialMarkdown?: string;
        title?: string;
      }>
    | undefined;

  useShortcut(
    { mod: true, shift: true, key: "d", preventDefault: true },
    () => {
      if (!DraftImpl) return;
      if (useSessionStore.getState().sessionId !== sessionId) return;
      setDraftOpen((v) => !v);
    }
  );

  const isPending = sessionId.startsWith("__pending_");

  const handleExport = useCallback(async () => {
    setOpen(false);
    setBusy(true);
    try {
      const sessionState = useSessionStore.getState();
      const messages =
        sessionState.sessionId === sessionId
          ? sessionState.messages
          : (sessionState.sessionSlices[sessionId]?.messages ?? []);
      if (messages.length === 0) {
        onToast?.("This session is empty; there is nothing to export.");
        return;
      }
      const md = buildSessionMarkdown(messages, title);
      const suggested = sanitizeFilename(title || "Conversation export") + ".md";
      const path = await saveDialog({
        defaultPath: suggested,
        filters: [{ name: "Markdown", extensions: ["md"] }],
      });
      if (!path) return;  
      await exportTextFile(path, md);
      onToast?.(`Exported to ${path}`);
    } catch (e) {
      onToast?.(`Export failed: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      setBusy(false);
    }
  }, [sessionId, title, onToast]);

  const handleTogglePin = useCallback(async () => {
    setOpen(false);
    if (isPending) {
      onToast?.("The session is still being created. Try again shortly.");
      return;
    }
    setBusy(true);
    try {
      await piSetSessionPinned(sessionId, !pinned);
      onToast?.(pinned ? "Session unpinned." : "Session pinned.");
      onSessionsChanged?.({ pinned: !pinned });
    } catch (e) {
      onToast?.(`Action failed: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      setBusy(false);
    }
  }, [sessionId, pinned, isPending, onToast, onSessionsChanged]);

  const handleArchive = useCallback(async () => {
    setOpen(false);
    if (isPending) {
      onToast?.("The session is still being created. Try again shortly.");
      return;
    }
    setBusy(true);
    try {
      await piSetSessionArchived(sessionId, true);
      onToast?.("Session archived. You can find it using the sidebar filters.");
      onSessionsChanged?.({ archived: true });
    } catch (e) {
      onToast?.(`Archive failed: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      setBusy(false);
    }
  }, [sessionId, isPending, onToast, onSessionsChanged]);

  const handleShowShortcuts = useCallback(() => {
    setOpen(false);
    onShowShortcuts?.();
  }, [onShowShortcuts]);

  return (
    <>
      {statusChip}
      <div className="topbar-actions">
        <DropdownMenu
          open={open}
          onOpenChange={setOpen}
          onClose={() => setOpen(false)}
          preferredPosition="below"
          align="right"
          ariaLabel="More actions"
          className="topbar-actions__menu"
          trigger={
            <button
              type="button"
              className="main-topbar__btn"
              aria-label="More actions"
              title="More actions"
              aria-haspopup="menu"
              aria-expanded={open}
              disabled={busy}
            >
              <MoreDotsIcon size="md" />
            </button>
          }
        >
          {DraftImpl ? (
            <button
              type="button"
              role="menuitem"
              className="app-dropdown__item topbar-actions__item"
              onClick={() => {
                setOpen(false);
                setDraftOpen(true);
              }}
              data-testid="topbar-draft-button"
            >
              <span className="topbar-actions__item-icon"><EditToolIcon size="sm" /></span>
              <span className="topbar-actions__item-label">New draft</span>
              <ShortcutHint chord={TOPBAR_ACTION_SHORTCUTS.draft} />
            </button>
          ) : null}
          <button type="button" role="menuitem" className="app-dropdown__item topbar-actions__item" onClick={handleExport}>
            <span className="topbar-actions__item-icon"><FileTextIcon size="sm" /></span>
            <span className="topbar-actions__item-label">Export as Markdown</span>
            <ShortcutHint chord={TOPBAR_ACTION_SHORTCUTS.exportMarkdown} />
          </button>
          <button type="button" role="menuitem" className="app-dropdown__item topbar-actions__item" onClick={handleTogglePin} disabled={isPending}>
            <span className="topbar-actions__item-icon"><PinFilledIcon size="sm" /></span>
            <span className="topbar-actions__item-label">{pinned ? "Unpin session" : "Pin session"}</span>
            <ShortcutHint chord={TOPBAR_ACTION_SHORTCUTS.togglePin} />
          </button>
          <button type="button" role="menuitem" className="app-dropdown__item topbar-actions__item" onClick={handleArchive} disabled={isPending}>
            <span className="topbar-actions__item-icon"><ArchiveIcon size="sm" /></span>
            <span className="topbar-actions__item-label">Archive session</span>
            <ShortcutHint chord={TOPBAR_ACTION_SHORTCUTS.archive} />
          </button>

          {onShowShortcuts && (
            <>
              <DropdownMenuDivider />
              <button
                type="button"
                role="menuitem"
                className="app-dropdown__item topbar-actions__item"
                onClick={handleShowShortcuts}
                data-testid="topbar-actions-shortcuts"
              >
                <span className="topbar-actions__item-icon"><KeyboardIcon size="sm" /></span>
                <span className="topbar-actions__item-label">Keyboard shortcuts</span>
                <ShortcutHint chord={TOPBAR_ACTION_SHORTCUTS.shortcutsHelp} />
              </button>
            </>
          )}
        </DropdownMenu>
      </div>
      {DraftImpl ? (
        <DraftImpl
          open={draftOpen}
          onClose={() => setDraftOpen(false)}
          onApply={(md) => {
            setDraftOpen(false);
            onToast?.(md ? `Draft applied (${md.length} characters).` : "Draft is empty.");
          }}
          onCopy={(md) => {
            void navigator.clipboard?.writeText(md).then(
              () => onToast?.("Draft Markdown copied to the clipboard."),
              () => onToast?.("Clipboard is unavailable."),
            );
          }}
        />
      ) : null}
    </>
  );
}

