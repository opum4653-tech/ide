/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";

import styles from "./FeedbackPopup.module.css";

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
  title = "用得还顺手吗?",
  description = "一句话就够。作为开源项目,这些反馈会直接决定下一个版本做什么。",
  placeholder = "想吐槽或者点赞的地方…",
  maxLength = 500,
  className,
}: FeedbackPopupProps) {
  const [sentiment, setSentiment] = useState<FeedbackSentiment | null>(null);
  const [comment, setComment] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  const shown = error ?? localError;
  const canSubmit = sentiment !== null && !busy;

  function submit() {
    if (!sentiment) {
      setLocalError("请先选择赞或踩");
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
      aria-label={title}
    >
      <div className={styles.head}>
        <h3 className={styles.title}>{title}</h3>
        {onDismiss && (
          <button
            type="button"
            className={styles.close}
            onClick={onDismiss}
            disabled={busy}
            aria-label="关闭反馈"
            data-testid="feedback-dismiss-icon"
          >
            ×
          </button>
        )}
      </div>

      <p className={styles.description}>{description}</p>

      <div className={styles.sentiments} role="radiogroup" aria-label="评价">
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
          <span>有帮助</span>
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
          <span>不太行</span>
        </button>
      </div>

      {!hideComment && (
        <>
          <textarea
            className={styles.textarea}
            value={comment}
            placeholder={placeholder}
            maxLength={maxLength}
            rows={3}
            disabled={busy}
            aria-label="反馈备注(可选)"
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
            先不填了
          </button>
        )}
        <button
          type="button"
          className={styles.primary}
          onClick={submit}
          disabled={!canSubmit}
          data-testid="feedback-submit"
        >
          {busy ? "提交中…" : "提交"}
        </button>
      </div>
    </div>
  );
}
