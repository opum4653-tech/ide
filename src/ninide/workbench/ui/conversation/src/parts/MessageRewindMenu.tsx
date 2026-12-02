/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { Undo2, GitFork } from "lucide-react";

export type MessageRewindMenuProps = {
   
  promptIndex?: number;
   
  sessionId?: string | null;
   
  messageId: string;
   
  allowFork?: boolean;

  onRewind?: (params: { promptIndex: number }) => Promise<void> | void;
  onFork?: () => void;
  onToast?: (msg: string) => void;
};

export function MessageRewindMenu({
  promptIndex,
  sessionId,
  messageId,
  allowFork = false,
  onRewind,
  onFork,
  onToast,
}: MessageRewindMenuProps) {
  const [busy, setBusy] = useState(false);

  const handleRewind = async () => {
    if (typeof promptIndex !== "number" || !sessionId || !onRewind) return;
    setBusy(true);
    try {
      await onRewind({ promptIndex });
      onToast?.("Resent from this message.");
    } catch (e) {
      onToast?.(`Could not resend: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      setBusy(false);
    }
  };

  const rewindDisabled = busy || typeof promptIndex !== "number" || !sessionId;

  return (
    <div
      className="msg-rewind-menu"
      data-message-id={messageId}
      data-prompt-index={typeof promptIndex === "number" ? promptIndex : undefined}
      role="group"
      aria-label="Message rewind and branch actions"
    >
      <button
        type="button"
        className="msg-rewind-menu__btn"
        data-testid="msg-rewind"
        onClick={handleRewind}
        disabled={rewindDisabled}
        title="Resend from this message"
        aria-label="Resend from this message"
      >
        <Undo2 size={13} strokeWidth={1.75} aria-hidden="true" />
      </button>
      {allowFork && onFork && (
        <button
          type="button"
          className="msg-rewind-menu__btn"
          data-testid="msg-fork"
          onClick={onFork}
          disabled={busy}
          title="Create a branch from this message"
          aria-label="Create a branch from this message"
        >
          <GitFork size={13} strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
