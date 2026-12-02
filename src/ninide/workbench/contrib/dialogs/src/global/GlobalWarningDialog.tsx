/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ConfirmDialog, type ConfirmTone } from "../ConfirmDialog";

export interface GlobalWarningDialogProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Global warning/confirmation dialog backed by the official `@ninide/ui-dialogs`
 * `ConfirmDialog` and `@ninide/ui-primitives` `Modal` (`@radix-ui/react-dialog`).
 */
export function GlobalWarningDialog(props: GlobalWarningDialogProps) {
  return <ConfirmDialog tone={props.tone ?? "warning"} {...props} />;
}
