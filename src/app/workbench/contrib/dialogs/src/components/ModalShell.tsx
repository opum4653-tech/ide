/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect } from "react";
import { Modal } from "@app/ui-primitives";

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
