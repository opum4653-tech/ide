/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useRef, useState } from "react";
import type { AutomationPermissionMode } from "@ninide/shared-types";

export function usePermissionConfirm({
  currentMode,
  initialMode,
  onConfirmedSubmit,
  onFallbackToDefault,
}: {
  currentMode: AutomationPermissionMode;
  initialMode?: AutomationPermissionMode;
  onConfirmedSubmit: () => void;
  onFallbackToDefault?: () => void;
}) {
  const [showConfirmDialog, setShowConfirmDialog] = useState(false);
  const pendingActionRef = useRef<(() => void) | null>(null);

  const needsConfirmation = currentMode === "fullAccess" && (!initialMode || initialMode === "default");

  const requestAction = useCallback(
    (action: () => void) => {
      if (needsConfirmation) {
        pendingActionRef.current = action;
        setShowConfirmDialog(true);
      } else {
        action();
      }
    },
    [needsConfirmation],
  );

  return {
    showConfirmDialog,
    requestSubmit: useCallback(() => {
      requestAction(onConfirmedSubmit);
    }, [requestAction, onConfirmedSubmit]),
    requestAction,
    handleConfirm: useCallback(() => {
      setShowConfirmDialog(false);
      const action = pendingActionRef.current;
      pendingActionRef.current = null;
      action?.();
    }, []),
    handleCancel: useCallback(() => {
      setShowConfirmDialog(false);
      pendingActionRef.current = null;
    }, []),
    handleFallbackToDefault: useCallback(() => {
      setShowConfirmDialog(false);
      pendingActionRef.current = null;
      onFallbackToDefault?.();
    }, [onFallbackToDefault]),
  };
}
