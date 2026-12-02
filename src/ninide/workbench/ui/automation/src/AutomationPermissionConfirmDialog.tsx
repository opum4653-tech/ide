/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useState } from "react";
import { useLocale } from "@ninide/ui-locale/client";
import { Checkbox } from "./controls";

function WarningIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  );
}

export function AutomationPermissionConfirmDialog({
  open,
  onConfirm,
  onCancel,
  onFallbackToDefault,
}: {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  onFallbackToDefault?: () => void;
}) {
  const locale = useLocale();
  const t = locale.t;
  const [acknowledged, setAcknowledged] = useState(false);
  const handleConfirm = useCallback(() => {
    if (!acknowledged) return;
    onConfirm();
    setAcknowledged(false);
  }, [acknowledged, onConfirm]);
  const handleCancel = useCallback(() => {
    onCancel();
    setAcknowledged(false);
  }, [onCancel]);
  const handleFallback = useCallback(() => {
    onFallbackToDefault?.();
    setAcknowledged(false);
  }, [onFallbackToDefault]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") handleCancel();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, handleCancel]);

  if (!open) return null;
  return (

  <div
    className="modal-overlay automation-permission-confirm__overlay"
    role="presentation"
    onClick={(e) => {
      if (e.target === e.currentTarget) handleCancel();
    }}
  >
    <div
      className="automation-permission-confirm__dialog"
      role="dialog"
      aria-modal="true"
      aria-label={t("automation.permission.confirmTitle")}
    >
        <div className="automation-permission-confirm__header">
          <span className="automation-permission-confirm__icon">
            <WarningIcon />
          </span>
          <h3 className="automation-permission-confirm__title">
            {t("automation.permission.confirmTitle")}
          </h3>
        </div>
        <p className="automation-permission-confirm__desc">
          {t("automation.permission.confirmDescription")}
        </p>
        <ul className="automation-permission-confirm__list">
          <li>{t("automation.permission.writeFiles")}</li>
          <li>{t("automation.permission.useConnectors")}</li>
          <li>{t("automation.permission.runCommands")}</li>
        </ul>
        <Checkbox
          className="automation-permission-confirm__checkbox"
          checked={acknowledged}
          onChange={setAcknowledged}
          label={t("automation.permission.acknowledge")}
        />
        <div className="automation-permission-confirm__actions">
          {onFallbackToDefault && (
            <button
              type="button"
              className="automation-permission-confirm__fallback-link"
              onClick={handleFallback}
            >
              {t("automation.permission.useDefault")}
            </button>
          )}
          <div className="automation-permission-confirm__actions-right">
            <button type="button" className="atm-btn atm-btn--secondary" onClick={handleCancel}>
              {t("common.cancel")}
            </button>
            <button
              type="button"
              className="atm-btn atm-btn--danger"
              disabled={!acknowledged}
              onClick={handleConfirm}
            >
              {t("automation.permission.confirmCreate")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
