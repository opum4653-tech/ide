/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { ThumbsUp, ThumbsDown } from "lucide-react";
import { FeedbackDialog } from "@ninide/ui-dialogs";
import { useFeedbackStore, type FeedbackRating } from "@ninide/ui-state/feedback-store";

export function FeedbackButtons({
  sessionId,
  messageId,
}: {
  sessionId: string;
  messageId: string;
}) {
  const entry = useFeedbackStore(
    (s) => s.entries[`${sessionId}:${messageId}`] ?? null,
  );
  const setRating = useFeedbackStore((s) => s.setRating);
  const current = entry?.rating ?? null;
   
  const [dialogOpen, setDialogOpen] = useState<FeedbackRating | null>(null);
  const click = (r: FeedbackRating) => {
     
    if (current === r) {
      setRating(sessionId, messageId, r);
      return;
    }
    setRating(sessionId, messageId, r);
    setDialogOpen(r);
  };
  return (
    <span className="msg__feedback">
      <button
        type="button"
        className={
          "msg__action-btn msg__feedback-btn" +
          (current === "up" ? " msg__feedback-btn--active" : "")
        }
        onClick={() => click("up")}
        title={current === "up" ? "Remove like" : "Like"}
        aria-label="Like"
        aria-pressed={current === "up"}
      >
        <ThumbsUp size={14} strokeWidth={1.75} />
      </button>
      <button
        type="button"
        className={
          "msg__action-btn msg__feedback-btn" +
          (current === "down" ? " msg__feedback-btn--active" : "")
        }
        onClick={() => click("down")}
        title={current === "down" ? "Remove dislike" : "Dislike"}
        aria-label="Dislike"
        aria-pressed={current === "down"}
      >
        <ThumbsDown size={14} strokeWidth={1.75} />
      </button>
      {dialogOpen && (
        <FeedbackDialog
          open={dialogOpen !== null}
          sessionId={sessionId}
          messageId={messageId}
          rating={dialogOpen}
          onClose={() => setDialogOpen(null)}
        />
      )}
    </span>
  );
}
