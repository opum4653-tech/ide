/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { localize } from "@ninide/nls";

import styles from "../styles/FeedbackPopup.module.css";

export type FeedbackSentiment = "up" | "down";

export interface FeedbackPayload {
  sentiment: FeedbackSentiment;
   
  comment: string;
}

export interface FeedbackPopupProps {
  onSubmit(payload: FeedbackPayload): void;
  onDismiss?(): void;
   
  hideComment?: boolean;
  busy?: boolean;
  error?: string;
  title?: string;
  description?: string;
  placeholder?: string;
   
  maxLength?: number;
   
  className?: string;
}

export function FeedbackPopup({
  onSubmit,
  onDismiss,
  hideComment = false,
  busy = false,
  error,
  title,
  description,
  placeholder,
  maxLength = 500,
  className,
}: FeedbackPopupProps) {
  const resolvedTitle = title ?? localize("onboarding.feedback.title", "How is it working so far?");
  const resolvedDescription = description ?? localize("onboarding.feedback.description", "One short note is enough. As an open-source project, your feedback directly shapes the next release.");
  const resolvedPlaceholder = placeholder ?? localize("onboarding.feedback.placeholder", "What works well or needs improvement...");
  const [sentiment, setSentiment] = useState<FeedbackSentiment | null>(null);
  const [comment, setComment] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  const shown = error ?? localError;
  const canSubmit = sentiment !== null && !busy;

  function submit() {
    if (!sentiment) {
      setLocalError(localize("onboarding.feedback.selectSentimentError", "Please select thumbs up or thumbs down first"));
      return;
    }
    setLocalError(null);
    onSubmit({ sentiment, comment: comment.trim() });
  }

  return (
    <div
      className={className ? `${styles.root} ${className}` : styles.root}
      data-testid="feedback-popup"
      role="dialog"
      aria-label={resolvedTitle}
    >
      <div className={styles.head}>
        <h3 className={styles.title}>{resolvedTitle}</h3>
        {onDismiss && (
          <button
            type="button"
            className={styles.close}
            onClick={onDismiss}
            disabled={busy}
            aria-label={localize("onboarding.feedback.closeAria", "Close feedback")}
            data-testid="feedback-dismiss-icon"
          >
            ×
          </button>
        )}
      </div>

      <p className={styles.description}>{resolvedDescription}</p>

      <div className={styles.sentiments} role="radiogroup" aria-label={localize("onboarding.feedback.ratingAria", "Rating")}>
        <button
          type="button"
          role="radio"
          aria-checked={sentiment === "up"}
          className={`${styles.sentiment} ${sentiment === "up" ? styles.sentimentActive : ""}`}
          onClick={() => {
            setLocalError(null);
            setSentiment(sentiment === "up" ? null : "up");
          }}
          disabled={busy}
          data-testid="feedback-up"
          data-active={sentiment === "up" ? "true" : "false"}
        >
          <ThumbsUp size={16} aria-hidden="true" />
          <span>{localize("onboarding.feedback.helpful", "Helpful")}</span>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={sentiment === "down"}
          className={`${styles.sentiment} ${sentiment === "down" ? styles.sentimentActive : ""}`}
          onClick={() => {
            setLocalError(null);
            setSentiment(sentiment === "down" ? null : "down");
          }}
          disabled={busy}
          data-testid="feedback-down"
          data-active={sentiment === "down" ? "true" : "false"}
        >
          <ThumbsDown size={16} aria-hidden="true" />
          <span>{localize("onboarding.feedback.needsWork", "Not great")}</span>
        </button>
      </div>

      {!hideComment && (
        <>
          <textarea
            className={styles.textarea}
            value={comment}
            placeholder={resolvedPlaceholder}
            maxLength={maxLength}
            rows={3}
            disabled={busy}
            aria-label={localize("onboarding.feedback.commentAria", "Feedback note (optional)")}
            onChange={(event) => setComment(event.target.value)}
            data-testid="feedback-comment"
          />
          <div className={styles.counter} data-testid="feedback-counter">
            {comment.length} / {maxLength}
          </div>
        </>
      )}

      {shown && (
        <p className={styles.error} role="alert" data-testid="feedback-error">
          {shown}
        </p>
      )}

      <div className={styles.footer}>
        {onDismiss && (
          <button
            type="button"
            className={styles.ghost}
            onClick={onDismiss}
            disabled={busy}
            data-testid="feedback-dismiss"
          >
            {localize("onboarding.feedback.skip", "Skip for now")}
          </button>
        )}
        <button
          type="button"
          className={styles.primary}
          onClick={submit}
          disabled={!canSubmit}
          data-testid="feedback-submit"
        >
          {busy ? localize("onboarding.feedback.submitting", "Submitting...") : localize("onboarding.feedback.submit", "Submit")}
        </button>
      </div>
    </div>
  );
}
