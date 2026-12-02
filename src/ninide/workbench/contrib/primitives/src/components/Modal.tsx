/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as Dialog from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import styles from "../styles/Modal.module.css";

export interface ModalProps {
  open: boolean;
  onClose?: () => void;
  title?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  className?: string;
  backdropClassName?: string;
  unstyledBody?: boolean;
  ariaLabel?: string;
}

export function Modal({
  open,
  onClose,
  title,
  footer,
  children,
  className,
  backdropClassName,
  unstyledBody = false,
  ariaLabel = "Dialog",
}: ModalProps) {
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose?.();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className={
            backdropClassName
              ? `${styles.backdrop} ${backdropClassName}`
              : styles.backdrop
          }
        />
        <Dialog.Content
          aria-label={title ? undefined : ariaLabel}
          className={className ? `${styles.dialog} ${className}` : styles.dialog}
          onEscapeKeyDown={() => onClose?.()}
          onInteractOutside={() => onClose?.()}
        >
          {title ? (
            <Dialog.Title className={styles.header}>{title}</Dialog.Title>
          ) : (
            <Dialog.Title className={styles.srOnly}>{ariaLabel}</Dialog.Title>
          )}
          {unstyledBody ? children : <div className={styles.body}>{children}</div>}
          {footer ? <footer className={styles.footer}>{footer}</footer> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
