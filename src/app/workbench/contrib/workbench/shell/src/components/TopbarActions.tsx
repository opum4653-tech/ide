/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useState, type ReactNode } from "react";
import { save as saveDialog } from "@app/platform/electronApi";
import { DropdownMenu } from "@app/primitives";
import {
  MoreDotsIcon,
  PinFilledIcon,
  ArchiveIcon,
  EditToolIcon,
  FileTextIcon,
} from "@app/primitives/icons";
import { useSlotComponents } from "@app/runtime/client";
import { useCommandHandler, useKeybindingUserKey } from "@app/keybinding";
import { CommandMenuItem } from "@app/keybinding/react";
import { useSessionStore } from "@app/state/sessionStore";
import {
  exportTextFile,
  ninsorAgentSetSessionPinned,
  ninsorAgentSetSessionArchived,
} from "@app/contract/ninsorAgentClient";
import { buildSessionMarkdown, sanitizeFilename } from "@/lib/files/exportMarkdown";
import { ShortcutHint } from "./ShortcutHint";

interface TopbarActionsProps {
  sessionId: string;
  title: string;
  pinned?: boolean;
  onToast?: (msg: string) => void;
   
  onSessionsChanged?: (patch?: Record<string, unknown>) => void;
   
  statusChip?: ReactNode;
}

export function TopbarActions({
  sessionId,
  title,
  pinned,
  onToast,
  onSessionsChanged,
  statusChip,
}: TopbarActionsProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recordingCommandId, setRecordingCommandId] = useState<string | null>(null);
   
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

  const isPending = sessionId.startsWith("__pending_");

  const draftUserKey = useKeybindingUserKey("workbench.action.chat.newDraft");
  const exportUserKey = useKeybindingUserKey("workbench.action.chat.exportMarkdown");
  const pinUserKey = useKeybindingUserKey("workbench.action.chat.togglePin");
  const archiveUserKey = useKeybindingUserKey("workbench.action.chat.archiveSession");

  const isCurrentSession = () => useSessionStore.getState().sessionId === sessionId;

  useCommandHandler(
    "workbench.action.chat.newDraft",
    DraftImpl
      ? () => {
          if (!isCurrentSession()) return false;
          setDraftOpen((v) => !v);
          return true;
        }
      : undefined,
  );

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
      await ninsorAgentSetSessionPinned(sessionId, !pinned);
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
      await ninsorAgentSetSessionArchived(sessionId, true);
      onToast?.("Session archived. You can find it using the sidebar filters.");
      onSessionsChanged?.({ archived: true });
    } catch (e) {
      onToast?.(`Archive failed: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      setBusy(false);
    }
  }, [sessionId, isPending, onToast, onSessionsChanged]);

  useCommandHandler("workbench.action.chat.exportMarkdown", () => {
    if (!isCurrentSession()) return false;
    void handleExport();
    return true;
  });
  useCommandHandler("workbench.action.chat.togglePin", () => {
    if (!isCurrentSession() || isPending) return false;
    void handleTogglePin();
    return true;
  });
  useCommandHandler("workbench.action.chat.archiveSession", () => {
    if (!isCurrentSession() || isPending) return false;
    void handleArchive();
    return true;
  });

  return (
    <>
      {statusChip}
      <div className="topbar-actions">
        <DropdownMenu
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (!next) setRecordingCommandId(null);
          }}
          onClose={() => {
            setRecordingCommandId(null);
            setOpen(false);
          }}
          disableCloseOnEscape={Boolean(recordingCommandId)}
          preferredPosition="below"
          align="right"
          ariaLabel="More actions"
          className={"topbar-actions__menu" + (recordingCommandId ? " app-dropdown--recording" : "")}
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
            <CommandMenuItem
              commandId="workbench.action.chat.newDraft"
              label="New draft"
              icon={<EditToolIcon size="sm" />}
              dataTestId="topbar-draft-button"
              recording={recordingCommandId === "workbench.action.chat.newDraft"}
              onStartRecord={() => setRecordingCommandId("workbench.action.chat.newDraft")}
              onStopRecord={() => setRecordingCommandId(null)}
              renderShortcut={() => (draftUserKey ? <ShortcutHint chord={draftUserKey} /> : null)}
              onSelect={() => {
                setOpen(false);
                setDraftOpen(true);
              }}
            />
          ) : null}
          <CommandMenuItem
            commandId="workbench.action.chat.exportMarkdown"
            label="Export as Markdown"
            icon={<FileTextIcon size="sm" />}
            recording={recordingCommandId === "workbench.action.chat.exportMarkdown"}
            onStartRecord={() => setRecordingCommandId("workbench.action.chat.exportMarkdown")}
            onStopRecord={() => setRecordingCommandId(null)}
            renderShortcut={() => (exportUserKey ? <ShortcutHint chord={exportUserKey} /> : null)}
            onSelect={() => void handleExport()}
          />
          <CommandMenuItem
            commandId="workbench.action.chat.togglePin"
            label={pinned ? "Unpin session" : "Pin session"}
            icon={<PinFilledIcon size="sm" />}
            disabled={isPending}
            recording={recordingCommandId === "workbench.action.chat.togglePin"}
            onStartRecord={() => setRecordingCommandId("workbench.action.chat.togglePin")}
            onStopRecord={() => setRecordingCommandId(null)}
            renderShortcut={() => (pinUserKey ? <ShortcutHint chord={pinUserKey} /> : null)}
            onSelect={() => void handleTogglePin()}
          />
          <CommandMenuItem
            commandId="workbench.action.chat.archiveSession"
            label="Archive session"
            icon={<ArchiveIcon size="sm" />}
            disabled={isPending}
            recording={recordingCommandId === "workbench.action.chat.archiveSession"}
            onStartRecord={() => setRecordingCommandId("workbench.action.chat.archiveSession")}
            onStopRecord={() => setRecordingCommandId(null)}
            renderShortcut={() => (archiveUserKey ? <ShortcutHint chord={archiveUserKey} /> : null)}
            onSelect={() => void handleArchive()}
          />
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

