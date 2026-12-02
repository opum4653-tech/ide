/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@ninide/nls";
import { useGlobalConfirmStore } from "@ninide/ui-state/global-confirm-store";
import { ConfirmDialog } from "@ninide/ui-dialogs";

export function GlobalConfirmHost(): React.ReactElement | null {
  const pending = useGlobalConfirmStore((state) => state.pending);
  const resolve = useGlobalConfirmStore((state) => state.resolve);
  if (!pending) return null;
  return (
    <ConfirmDialog
      open
      title={pending.title}
      {...(pending.description === undefined ? {} : { description: pending.description })}
      {...(pending.tone === undefined ? {} : { tone: pending.tone })}
      {...(pending.confirmLabel === undefined ? {} : { confirmLabel: pending.confirmLabel })}
      cancelLabel={pending.cancelLabel ?? localize("common.cancel", "Cancel")}
      onConfirm={() => resolve(pending.id, true)}
      onCancel={() => resolve(pending.id, false)}
    />
  );
}
