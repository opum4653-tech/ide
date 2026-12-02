/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect } from "react";
import { localize } from "@ninide/nls";
import { Modal } from "@ninide/ui-primitives";

export type ModalTone = "info" | "warning" | "danger" | "neutral";

export interface ModalShellProps {
  open: boolean;

  tone?: ModalTone;

  size?: "sm" | "md" | "lg" | "xl";

  variant?: "default" | "prompt" | "wide";
   
  ariaLabel?: string;
   
  role?: "dialog" | "alertdialog";
   
  className?: string;
   
  closeOnEsc?: boolean;
   
  closeOnBackdrop?: boolean;
   
  busy?: boolean;
  onClose: () => void;
  children: React.ReactNode;
}

export function ModalShell({
  open,
  tone = "info",
  size = "md",
  variant = "default",
  ariaLabel,
  role = "dialog",
  className,
  closeOnEsc = true,
  closeOnBackdrop = true,
  busy = false,
  onClose,
  children,
}: ModalShellProps) {
  useEffect(() => {
    if (!open || (!closeOnEsc && !closeOnBackdrop)) return undefined;
    const handler = (event: KeyboardEvent) => {
      if (busy) return;
      if (event.key === "Escape" && closeOnEsc) {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, busy, closeOnEsc, onClose]);

  useEffect(() => {
    if (!open) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  if (!open) return null;

  const shellClass = [
    "request-modal",
    `request-modal--${tone}`,
    `request-modal--${size}`,
    variant === "prompt" ? "request-modal--prompt" : "",
    variant === "wide" ? "request-modal--wide" : "",
    className ? className : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy && closeOnBackdrop && closeOnEsc) onClose();
      }}
      unstyledBody
      className={shellClass}
      ariaLabel={ariaLabel}
    >
      {children}
    </Modal>
  );
}

export interface ModalHeadProps {
  icon?: React.ReactNode;
   
  eyebrow?: React.ReactNode;
   
  title: React.ReactNode;
   
  badge?: React.ReactNode;
   
  meta?: React.ReactNode;
   
  onClose?: () => void;
}

export function ModalHead({
  icon,
  eyebrow,
  title,
  badge,
  meta,
  onClose,
}: ModalHeadProps) {
  return (
    <div className="request-modal__head">
      <div className="request-modal__identity">
        {icon ? (
          <span className="request-modal__icon" aria-hidden="true">
            {icon}
          </span>
        ) : null}
        <div className="request-modal__heading">
          {eyebrow ? <span className="request-modal__eyebrow">{eyebrow}</span> : null}
          <div className="request-modal__title-row">
            <h2 className="request-modal__title">{title}</h2>
            {badge ? <span className="request-modal__badge">{badge}</span> : null}
          </div>
        </div>
      </div>
      <div className="request-modal__head-meta">
        {meta}
        {onClose ? (
          <button
            type="button"
            className="request-modal__close"
            onClick={onClose}
            aria-label={localize("common.close", "Close")}
          >
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M6 6 L18 18" />
              <path d="M18 6 L6 18" />
            </svg>
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function ModalBody({
  divided,
  padded = true,
  className,
  children,
}: {
  divided?: boolean;
  padded?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const classes = [
    "request-modal__body",
    padded ? "" : "request-modal__body--flush",
    divided ? "request-modal__body--divided" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");
  return <div className={classes}>{children}</div>;
}

export function ModalFooter({
  hint,
  className,
  children,
}: {
  hint?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  const classes = ["request-modal__footer", className ?? ""].filter(Boolean).join(" ");
  return (
    <div className={classes}>
      {hint ? <span className="request-modal__hint">{hint}</span> : <span />}
      <div className="request-modal__actions">{children}</div>
    </div>
  );
}
