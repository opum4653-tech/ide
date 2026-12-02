/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import AlertTriangle from "lucide-react/dist/esm/icons/alert-triangle";
import ChevronDown from "lucide-react/dist/esm/icons/chevron-down";
import Copy from "lucide-react/dist/esm/icons/copy";
import { useCallback, useState } from "react";
import { formatPiError } from "@/lib/platform/errorFormat";
export interface TurnErrorInfo {
  message: string;
  code?: string;
}
type MessageError = TurnErrorInfo;

const CODE_TITLES: Record<string, string> = {
  billing_error: "Insufficient provider credit or quota",
  rate_limit_error: "Model usage limit reached",
  auth_error: "Invalid or unauthorized API key",
  permission_error: "This account cannot access the selected model",
  model_not_found: "The selected model was not found or is unavailable",
  provider_error: "The model provider is temporarily unavailable",
  network_error: "Network connection interrupted",
  aborted: "Generation was stopped",
};

const CONFIGURATION_CODES = new Set([
  "billing_error",
  "auth_error",
  "permission_error",
  "model_not_found",
]);

function titleFor(error: MessageError): string {
  if (error.code && CODE_TITLES[error.code]) return CODE_TITLES[error.code];
  return "This response could not be completed";
}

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
      onToast?.("Clipboard access is unavailable in this environment.");
      return;
    }
    navigator.clipboard
      .writeText(raw)
      .then(() => onToast?.("Error details copied."))
      .catch(() => onToast?.("Could not copy error details."));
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
            title="Copy error details"
          >
            <Copy size={12} strokeWidth={2} aria-hidden="true" />
            Copy
          </button>
          {onOpenSettings && code && CONFIGURATION_CODES.has(code) && (
            <button
              type="button"
              className="turn-error__btn"
              onClick={onOpenSettings}
              title="Open settings to check the model configuration"
            >
              Open settings
            </button>
          )}
          {onRetry && (
            <button
              type="button"
              className="turn-error__btn turn-error__btn--primary"
              onClick={onRetry}
              title="Regenerate this response"
            >
              Retry
            </button>
          )}
        </div>
      </div>
      {display && (
        <div className={"turn-error__body" + (expanded ? " turn-error__body--expanded" : "")}>
          <pre className="turn-error__text">{expanded && hasRawTechnical ? `${display}\n\nDetails: ${raw}` : display}</pre>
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
              {expanded ? "Hide details" : "Show details"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
