/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useCallback, useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { localize } from "@app/nls";
import type { CodeBlockAction } from "../controller/types";

type Props = {
  code: string;
  language: string;
  actions?: CodeBlockAction[];
  requestId?: string;
  onAction?: (
    action: string,
    code: string,
    language: string,
    requestId?: string,
  ) => void;
  copyIconOnly?: boolean;
};

export const CodeBlockActions = memo(function CodeBlockActions({
  code,
  language,
  actions = [],
  requestId,
  onAction,
  copyIconOnly = true,
}: Props) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(t);
  }, [copied]);

  const handleCopy = useCallback(() => {
    if (!code) return;
    const done = () => {
      setCopied(true);
      onAction?.("copy", code, language, requestId);
    };
    const write = async () => {
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(code);
          done();
          return;
        } catch {
          // Fall back to Electron clipboard IPC bridge when DOM clipboard requires user gesture focus
        }
      }
      const api = (window as Window & {
        api?: { invoke?: (channel: string, payload?: unknown) => Promise<unknown> };
      }).api;
      if (typeof api?.invoke === "function") {
        try {
          await api.invoke("clipboard:write-text", code);
          done();
        } catch {
          // Ignore clipboard write errors cleanly
        }
      }
    };
    void write();
  }, [code, language, onAction, requestId]);

  const visibleActions = actions.filter((action) => {
    if (!action.condition) return true;
    return action.condition(code, language);
  });

  return (
    <div className="md-code-actions">
      <button
        type="button"
        className="md-code-action"
        onClick={handleCopy}
        aria-label={copied ? localize("markdown.code.copied", "Copied") : localize("markdown.code.copy", "Copy")}
        title={copied ? localize("markdown.code.copied", "Copied") : localize("markdown.code.copy", "Copy")}
      >
        {copied ? (
          <Check size={14} className="md-code-action-icon md-code-action-icon--ok" />
        ) : (
          <Copy size={14} className="md-code-action-icon" />
        )}
        {!copyIconOnly && (
          <span className="md-code-action-label">{copied ? localize("markdown.code.copied", "Copied") : localize("markdown.code.copy", "Copy")}</span>
        )}
      </button>
      {visibleActions.map((action) => {

        const isDisabled =
          typeof action.disabled === "function"
            ? action.disabled(code, language)
            : Boolean(action.disabled);
        const variantCls =
          action.variant === "primary" ? " md-code-action--primary" : "";
        return (
          <button
            key={action.id}
            type="button"
            className={"md-code-action" + variantCls}
            title={action.description || action.label}
            aria-label={action.label}
            aria-disabled={isDisabled || undefined}
            disabled={isDisabled}
            onClick={() => {
              if (isDisabled) return;
              action.onClick(code, language);
              onAction?.(action.id, code, language, requestId);
            }}
          >
            {action.icon}
            <span className="md-code-action-label">{action.label}</span>
          </button>
        );
      })}
    </div>
  );
});
