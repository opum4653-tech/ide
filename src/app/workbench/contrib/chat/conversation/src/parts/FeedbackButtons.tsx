/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { Check, ThumbsDown, ThumbsUp } from "lucide-react";
import { FeedbackDialog } from "@app/dialogs";
import { DropdownMenu } from "@app/primitives";
import { useFeedbackStore, type FeedbackRating } from "@app/state/feedbackStore";

function FeedbackDuoIcon() {
  return (
    <svg
      width={13}
      height={13}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M2 7.5h2.2V12H2z" />
      <path d="M4.2 7.5 6.6 3.1a1.2 1.2 0 0 1 2.2.65V6.5h2.25a1.1 1.1 0 0 1 1.08 1.3l-.5 2.75A1.1 1.1 0 0 1 10.55 11.5H4.2z" />
      <path d="M19.8 12.5H22V17h-2.2z" />
      <path d="m19.8 16.5-2.4 4.4a1.2 1.2 0 0 1-2.2-.65V17.5h-2.25a1.1 1.1 0 0 1-1.08-1.3l.5-2.75a1.1 1.1 0 0 1 1.08-.95h6.35z" />
    </svg>
  );
}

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

  const [menuOpen, setMenuOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState<FeedbackRating | null>(null);

  const selectFeedback = (rating: FeedbackRating) => {
    setMenuOpen(false);
    if (current === rating) {
      setRating(sessionId, messageId, rating);
      return;
    }
    setRating(sessionId, messageId, rating);
    setDialogOpen(rating);
  };

  return (
    <span className="msg__feedback">
      <DropdownMenu
        open={menuOpen}
        onOpenChange={setMenuOpen}
        onClose={() => setMenuOpen(false)}
        align="left"
        preferredPosition="below"
        ariaLabel="Feedback options"
        className="msg__feedback-menu"
        trigger={
          <button
            type="button"
            data-testid="msg-feedback-trigger"
            className={
              "msg__action-btn msg__feedback-btn" +
              (current ? " msg__feedback-btn--active" : "")
            }
            title={
              current === "up"
                ? "Good response"
                : current === "down"
                  ? "Bad response"
                  : "Feedback"
            }
            aria-label="Feedback"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            {current === "up" ? (
              <ThumbsUp size={13} strokeWidth={1.75} aria-hidden="true" />
            ) : current === "down" ? (
              <ThumbsDown size={13} strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <FeedbackDuoIcon />
            )}
          </button>
        }
      >
        <button
          type="button"
          role="menuitem"
          data-testid="msg-feedback-good"
          className={
            "app-dropdown__item" +
            (current === "up" ? " app-dropdown__item--active" : "")
          }
          onClick={() => selectFeedback("up")}
        >
          <ThumbsUp size={14} strokeWidth={1.75} className="app-dropdown__item-icon" aria-hidden="true" />
          <span className="app-dropdown__item-label">Good response</span>
          {current === "up" ? (
            <Check size={14} strokeWidth={2} className="app-select__check" aria-hidden="true" />
          ) : null}
        </button>
        <button
          type="button"
          role="menuitem"
          data-testid="msg-feedback-bad"
          className={
            "app-dropdown__item" +
            (current === "down" ? " app-dropdown__item--active" : "")
          }
          onClick={() => selectFeedback("down")}
        >
          <ThumbsDown size={14} strokeWidth={1.75} className="app-dropdown__item-icon" aria-hidden="true" />
          <span className="app-dropdown__item-label">Bad response</span>
          {current === "down" ? (
            <Check size={14} strokeWidth={2} className="app-select__check" aria-hidden="true" />
          ) : null}
        </button>
      </DropdownMenu>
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
