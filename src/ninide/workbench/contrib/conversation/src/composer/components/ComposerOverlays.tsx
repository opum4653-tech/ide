/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { KeyboardEvent as ReactKeyboardEvent } from "react";

export function ComposerSetupHint({
  visible,
  onOpenSettings,
}: {
  visible: boolean;
  onOpenSettings?: () => void;
}) {
  if (!visible) return null;
  return (
    <button
      type="button"
      className="wb-composer__setup-hint"
      onKeyDown={(event: ReactKeyboardEvent<HTMLButtonElement>) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onOpenSettings?.();
      }}
      onClick={(event) => {
        event.stopPropagation();
        onOpenSettings?.();
      }}
    >
      {null}
      <span className="wb-sr-only">Configure an API key to get started</span>
    </button>
  );
}

export function ComposerDropzone({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <div className="wb-composer__dropzone" role="status" aria-live="polite">
      <span className="wb-composer__dropzone-text">Drop to add files to the conversation</span>
    </div>
  );
}
