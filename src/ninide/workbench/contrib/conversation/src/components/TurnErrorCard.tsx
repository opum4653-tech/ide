/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import AlertTriangle from "lucide-react/dist/esm/icons/alert-triangle";
import ChevronDown from "lucide-react/dist/esm/icons/chevron-down";
import Copy from "lucide-react/dist/esm/icons/copy";
import { useCallback, useState } from "react";
import { localize } from "@ninide/nls";
import { formatPiError } from "@ninide/platform/error-format";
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
      return localize("turnError.title.default", "This response could not be completed");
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
  onOpenSettings,
  onToast,
}: {
  error: MessageError;
   
  onRetry?: () => void;
   
  onOpenSettings?: () => void;
  onToast?: (msg: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const raw = error.message.trim();
  const formatted = formatPiError(raw);
  const display = formatted && formatted !== raw ? formatted : raw;
  const hasRawTechnical = Boolean(formatted && formatted !== raw);
  const isLong = hasRawTechnical || display.includes("\n") || display.length > 180;
  const code = error.code;

  const copy = useCallback(() => {
    if (!navigator.clipboard?.writeText) {
      onToast?.(localize("turnError.toast.clipboardUnavailable", "Clipboard access is unavailable in this environment."));
      return;
    }
    navigator.clipboard
      .writeText(raw)
      .then(() => onToast?.(localize("turnError.toast.copied", "Error details copied.")))
      .catch(() => onToast?.(localize("turnError.toast.copyFailed", "Could not copy error details.")));
  }, [raw, onToast]);

  return (
    <div className="turn-error" role="alert" data-error-code={code ?? "unknown"}>
      <div className="turn-error__head">
        <span className="turn-error__icon" aria-hidden="true">
          <AlertTriangle size={15} strokeWidth={2} />
        </span>
        <span className="turn-error__title">{titleFor(error)}</span>
        {code && <code className="turn-error__code">{code}</code>}
        <div className="turn-error__actions">
          <button
            type="button"
            className="turn-error__btn"
            onClick={copy}
            title={localize("turnError.action.copyTooltip", "Copy error details")}
          >
            <Copy size={12} strokeWidth={2} aria-hidden="true" />
            {localize("turnError.action.copy", "Copy")}
          </button>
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
          {onRetry && (
            <button
              type="button"
              className="turn-error__btn turn-error__btn--primary"
              onClick={onRetry}
              title={localize("turnError.action.retryTooltip", "Regenerate this response")}
            >
              {localize("turnError.action.retry", "Retry")}
            </button>
          )}
        </div>
      </div>
      {display && (
        <div className={"turn-error__body" + (expanded ? " turn-error__body--expanded" : "")}>
          <pre className="turn-error__text">
            {expanded && hasRawTechnical
              ? `${display}\n\n${localize("turnError.detailsPrefix", "Details:")} ${raw}`
              : display}
          </pre>
          {isLong && (
            <button
              type="button"
              className="turn-error__toggle"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
            >
              <ChevronDown
                size={12}
                strokeWidth={2}
                aria-hidden="true"
                style={{ transform: expanded ? "rotate(180deg)" : undefined }}
              />
              {expanded
                ? localize("turnError.action.hideDetails", "Hide details")
                : localize("turnError.action.showDetails", "Show details")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
