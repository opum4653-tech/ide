/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { Star, ThumbsDown, ThumbsUp } from "lucide-react";
import { localize } from "@ninide/nls";
import { useFeedbackStore, type FeedbackRating } from "@ninide/ui-state/feedback-store";
import { XCloseIcon } from "@ninide/ui-primitives/icons";

interface FeedbackDialogProps {
  open: boolean;
  sessionId: string;
  messageId: string;
   
  rating: FeedbackRating;
  onClose: () => void;
  onToast?: (msg: string) => void;
}

const STAR_LABELS: Record<number, string> = {
  1: "Very poor",
  2: "Poor",
  3: "Okay",
  4: "Good",
  5: "Excellent",
};

export function FeedbackDialog({
  open,
  sessionId,
  messageId,
  rating,
  onClose,
  onToast,
}: FeedbackDialogProps) {
  const [stars, setStars] = useState(0);
  const [hover, setHover] = useState(0);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (open) {
      setStars(0);
      setHover(0);
      setNote("");
    }
  }, [open]);

  const submit = () => {
    useFeedbackStore
      .getState()
      .setDetailed(sessionId, messageId, {
        rating,
        stars: stars > 0 ? stars : undefined,
        note: note.trim() || undefined,
      });
    onToast?.(localize("dialogs.feedback.submitted", "Feedback submitted"));
    onClose();
  };

  if (!open) return null;

  const shown = hover || stars;

  return (
    <div
      className="feedback-dialog__overlay"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="feedback-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={localize("dialogs.feedback.ariaLabel", "Message Feedback")}
      >
        <div className="feedback-dialog__head">
          <span className="feedback-dialog__rating">
            {rating === "up" ? <ThumbsUp size={16} aria-hidden="true" /> : <ThumbsDown size={16} aria-hidden="true" />}
            {rating === "up" ? localize("dialogs.feedback.helpful", "You liked this response") : localize("dialogs.feedback.needsWork", "This response needs improvement")}
          </span>
          <button
            type="button"
            className="feedback-dialog__close"
            onClick={onClose}
            aria-label={localize("common.close", "Close")}
          >
            <XCloseIcon size="sm" />
          </button>
        </div>
        <div className="feedback-dialog__body">
          <div className="feedback-dialog__stars">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                className={
                  "feedback-dialog__star" +
                  (shown >= n ? " feedback-dialog__star--active" : "")
                }
                onClick={() => setStars(n)}
                onMouseEnter={() => setHover(n)}
                onMouseLeave={() => setHover(0)}
                aria-label={localize("dialogs.feedback.starsAria", "{0} stars", n)}
              >
                <Star size={16} fill={shown >= n ? "currentColor" : "none"} aria-hidden="true" />
              </button>
            ))}
            <span className="feedback-dialog__star-label">
              {shown > 0 ? STAR_LABELS[shown] : localize("dialogs.feedback.clickToRate", "Click to rate (optional)")}
            </span>
          </div>
          <textarea
            className="feedback-dialog__note"
            placeholder={localize("dialogs.feedback.notePlaceholder", "Additional comments (optional)")}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
          />
        </div>
        <div className="feedback-dialog__foot">
          <button
            type="button"
            className="feedback-dialog__btn"
            onClick={onClose}
          >
            {localize("common.cancel", "Cancel")}
          </button>
          <button
            type="button"
            className="feedback-dialog__btn feedback-dialog__btn--primary"
            onClick={submit}
          >
            {localize("common.submit", "Submit")}
          </button>
        </div>
      </div>
    </div>
  );
}
