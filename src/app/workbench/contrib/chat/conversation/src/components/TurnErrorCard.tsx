/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import AlertCircle from "lucide-react/dist/esm/icons/alert-circle";
import ChevronRight from "lucide-react/dist/esm/icons/chevron-right";
import Copy from "lucide-react/dist/esm/icons/copy";
import { useCallback, useState } from "react";
import { localize } from "@app/nls";
import { formatNinsorError } from "@app/platform/errorFormat";

export interface TurnErrorInfo {
  message: string;
  code?: string;
}
type MessageError = TurnErrorInfo;

function titleFor(error: MessageError): string {
  switch (error.code) {
    case "billing_error":
      return localize("turnError.title.billing", "Insufficient provider credit or quota");
    case "rate_limit_error":
      return localize("turnError.title.rateLimit", "Model usage limit reached");
    case "auth_error":
      return localize("turnError.title.auth", "Invalid or unauthorized API key");
    case "permission_error":
      return localize("turnError.title.permission", "This account cannot access the selected model");
    case "model_not_found":
      return localize("turnError.title.modelNotFound", "The selected model was not found or is unavailable");
    case "provider_error":
      return localize("turnError.title.provider", "The model provider is temporarily unavailable");
    case "network_error":
      return localize("turnError.title.network", "Network connection interrupted");
    case "aborted":
      return localize("turnError.title.aborted", "Generation was stopped");
    default:
      return localize("turnError.title.default", "Agent terminated due to error");
  }
}

const CONFIGURATION_CODES = new Set([
  "billing_error",
  "auth_error",
  "permission_error",
  "model_not_found",
]);

export function TurnErrorCard({
  error,
  onRetry,
  onDismiss,
  onOpenSettings,
  onToast,
  dismissed: controlledDismissed,
}: {
  error: MessageError;
  onRetry?: () => void;
  onDismiss?: () => void;
  onOpenSettings?: () => void;
  onToast?: (msg: string) => void;
  dismissed?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [localDismissed, setLocalDismissed] = useState(false);
  const dismissed = controlledDismissed ?? localDismissed;

  const raw = error.message.trim();
  const formatted = formatNinsorError(raw);
  const display = formatted && formatted !== raw ? formatted : raw;
  const code = error.code;
  const firstLine = (display.split(/\r?\n/)[0] || titleFor(error)).trim();

  const copy = useCallback(() => {
    const debugPayload = [
      `Reason: ${titleFor(error)}`,
      ...(code ? [`Code: ${code}`] : []),
      ...(raw ? [`Message: ${raw}`] : []),
    ].join("\n");
    if (!navigator.clipboard?.writeText) {
      onToast?.(localize("turnError.toast.clipboardUnavailable", "Clipboard access is unavailable in this environment."));
      return;
    }
    navigator.clipboard
      .writeText(debugPayload)
      .then(() => onToast?.(localize("turnError.toast.copied", "Debug info copied.")))
      .catch(() => onToast?.(localize("turnError.toast.copyFailed", "Could not copy debug info.")));
  }, [code, error, raw, onToast]);

  if (dismissed) return null;

  return (
    <div className="turn-error-wrap" data-error-code={code ?? "unknown"}>
      {display && (
        <div className="turn-error-line">
          <button
            type="button"
            className="turn-error-line__toggle"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            data-testid="turn-error-line-toggle"
          >
            <span className="turn-error-line__prefix">{localize("turnError.linePrefix", "Error")}</span>
            <span className="turn-error-line__summary">{firstLine}</span>
            <ChevronRight
              size={13}
              strokeWidth={1.75}
              aria-hidden="true"
              className={expanded ? "turn-error-line__caret turn-error-line__caret--open" : "turn-error-line__caret"}
            />
          </button>
          {expanded && (
            <div className="turn-error__body turn-error__body--expanded" data-testid="turn-error-details">
              <pre className="turn-error__text">{raw || display}</pre>
            </div>
          )}
        </div>
      )}

      <div className="turn-error" role="alert" data-testid="turn-error-card">
        <div className="turn-error__head">
          <span className="turn-error__icon" aria-hidden="true">
            <AlertCircle size={15} strokeWidth={2} />
          </span>
          <span className="turn-error__title">
            {titleFor(error)}
          </span>
          {code && <code className="turn-error__code">{code}</code>}
        </div>
        <p className="turn-error__desc">
          {localize(
            "turnError.terminated.body",
            "You can prompt the model to try again or start a new conversation if the error persists.",
          )}
        </p>
        <div className="turn-error__actions">
          <button
            type="button"
            className="turn-error__btn"
            onClick={() => {
              setLocalDismissed(true);
              onDismiss?.();
            }}
            data-testid="turn-error-dismiss"
          >
            {localize("turnError.action.dismiss", "Dismiss")}
          </button>
          <div className="turn-error__actions-right">
            {onOpenSettings && code && CONFIGURATION_CODES.has(code) && (
              <button
                type="button"
                className="turn-error__btn"
                onClick={onOpenSettings}
                title={localize("turnError.action.openSettingsTooltip", "Open settings to check the model configuration")}
              >
                {localize("turnError.action.openSettings", "Open settings")}
              </button>
            )}
            <button
              type="button"
              className="turn-error__btn"
              onClick={copy}
              title={localize("turnError.action.copyTooltip", "Copy error debug info")}
              data-testid="turn-error-copy"
            >
              <Copy size={12} strokeWidth={2} aria-hidden="true" />
              {localize("turnError.action.copyDebug", "Copy debug info")}
            </button>
            {onRetry && (
              <button
                type="button"
                className="turn-error__btn turn-error__btn--primary"
                onClick={onRetry}
                title={localize("turnError.action.continueTooltip", "Send Continue to resume the agent")}
                data-testid="turn-error-retry"
              >
                {localize("turnError.action.retry", "Retry")}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
