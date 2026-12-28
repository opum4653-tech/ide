/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotMap } from "@app/slots";

export type { SlotMap };

declare module "@app/slots" {
  interface SlotMap {
     
    "overlay.folder-trust": { kind: "single"; scope: "root" };

    "overlay.sign-in": { kind: "single"; scope: "root" };
  }
}

export { CasdoorSignInDialog } from "../components/CasdoorSignInDialog";
export type { CasdoorSignInDialogProps } from "../components/CasdoorSignInDialog";

export { ConfirmDialog } from "../components/ConfirmDialog";
export type { ConfirmTone } from "../components/ConfirmDialog";

export { GlobalWarningDialog, type GlobalWarningDialogProps } from "./global";

export { FeedbackDialog } from "../components/FeedbackDialog";

export { FolderTrustDialog } from "../components/FolderTrustDialog";

export { ImagePreviewModal } from "../components/ImagePreviewModal";
export type { ImagePreviewItem, ImagePreviewModalProps } from "../components/ImagePreviewModal";

export { ModalIcon } from "../components/ModalIcon";

export { ModalShell } from "../components/ModalShell";
export type { ModalTone, ModalShellProps } from "../components/ModalShell";

export { PermissionInlineCard } from "../components/PermissionDialog";

export { ProjectConfirmDialog, ProjectInputDialog } from "../components/ProjectDialog";

export { PromptDialog } from "../components/PromptDialog";
