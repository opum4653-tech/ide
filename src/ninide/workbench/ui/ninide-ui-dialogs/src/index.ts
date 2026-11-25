 
















import type { SlotMap } from "@ninide/ui-slots";

export type { SlotMap };

declare module "@ninide/ui-slots" {
  interface SlotMap {
     






    "overlay.about": { kind: "single"; scope: "root" };
     
    "overlay.folder-trust": { kind: "single"; scope: "root" };
     




    "overlay.sign-in": { kind: "single"; scope: "root" };
  }
}

export { AboutDialog } from "./AboutDialog";

export { CasdoorSignInDialog } from "./CasdoorSignInDialog";
export type { CasdoorSignInDialogProps } from "./CasdoorSignInDialog";

export { ConfirmDialog } from "./ConfirmDialog";
export type { ConfirmTone } from "./ConfirmDialog";

export { FeedbackDialog } from "./FeedbackDialog";

export { FolderTrustDialog } from "./FolderTrustDialog";

export { ModalIcon } from "./ModalIcon";

export { ModalShell, ModalHead, ModalBody, ModalFooter } from "./ModalShell";
export type { ModalTone, ModalShellProps, ModalHeadProps } from "./ModalShell";

export { PermissionInlineCard } from "./PermissionDialog";

export { ProjectConfirmDialog, ProjectInputDialog } from "./ProjectDialog";

export { PromptDialog } from "./PromptDialog";
