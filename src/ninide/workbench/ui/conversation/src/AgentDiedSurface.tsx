/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback } from "react";
import { AlertTriangle } from "lucide-react";

export interface AgentDiedSurfaceProps {
  error?: Error | string;
  onRetry?: () => void;
  onBack?: () => void;
}

export function AgentDiedSurface({ error, onRetry, onBack }: AgentDiedSurfaceProps) {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "Unknown error";
  const handleRetry = useCallback(() => {
    onRetry?.();
  }, [onRetry]);

  return (
    <div className="wb-error-surface wb-error-surface--agent-died" role="alert">
      <AlertTriangle className="wb-error-surface__icon" aria-hidden="true" />
      <h3 className="wb-error-surface__title">The assistant process has exited</h3>
      <p className="wb-error-surface__detail">{message}</p>
      <div className="wb-error-surface__actions">
        {onRetry && (
          <button
            type="button"
            className="wb-error-surface__btn wb-error-surface__btn--primary"
            onClick={handleRetry}
          >
            Retry
          </button>
        )}
        {onBack && (
          <button type="button" className="wb-error-surface__btn" onClick={onBack}>
            Return to sessions
          </button>
        )}
      </div>
    </div>
  );
}
