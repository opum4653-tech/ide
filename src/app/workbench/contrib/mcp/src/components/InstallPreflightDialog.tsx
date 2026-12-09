/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef } from "react";
import { localize } from "@app/nls";
import { Modal } from "@app/ui-primitives";
import type { InstallPreflight, PreflightItem, PreflightLevel } from "../controller/installPreflight";
import styles from "../styles/InstallPreflightDialog.module.css";

const LEVEL_CLASS: Record<PreflightLevel, string> = {
  info: styles.itemInfo,
  warning: styles.itemWarning,
  danger: styles.itemDanger,
};

const ACTION_LABEL: Record<InstallPreflight["action"], string> = {
  install: "Fresh Install",
  upgrade: "Upgrade",
  reinstall: "Reinstall",
};

function PreflightItems({ items }: { items: PreflightItem[] }) {
  return (
    <>
      {items.map((item) => (
        <div
          key={item.id}
          className={`${styles.item} ${LEVEL_CLASS[item.level]}`}
          data-testid={`preflight-item-${item.id}`}
          data-level={item.level}
        >
          <span className={styles.itemLabel}>{item.label}</span>
          <span className={styles.itemDetail}>{item.detail}</span>
        </div>
      ))}
    </>
  );
}

export interface InstallPreflightDialogProps {
  open: boolean;
  plan: InstallPreflight | null;
  onCancel(): void;
   
  onConfirm(): void;
}

export function InstallPreflightDialog({ open, plan, onCancel, onConfirm }: InstallPreflightDialogProps) {
  const confirmRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCancel();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, onCancel]);

  useEffect(() => {
    if (open) confirmRef.current?.focus();
  }, [open]);

  if (!open || !plan) return null;

  const blocked = plan.blockers.length > 0;
  const target = `${plan.pluginName}${plan.version ? ` v${plan.version}` : ""}`;

  return (
    <Modal
      open={open}
      onClose={onCancel}
      unstyledBody
      className="request-modal request-modal--info request-modal--md"
      ariaLabel={localize("mcp.preflight.installAria", "Install {0}", target)}
    >
      <div className="monaco-dialog-box" data-testid="install-preflight" role="alertdialog" aria-modal="true">
        <div className="dialog-toolbar-row">
          <button
            type="button"
            className="request-modal__close"
            onClick={onCancel}
            aria-label={localize("common.close", "Close")}
          >
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 6 L18 18" />
              <path d="M18 6 L6 18" />
            </svg>
          </button>
        </div>

        <div className="dialog-message-row">
          <div className="dialog-message-container">
            <h2 className="dialog-message">{target} ({ACTION_LABEL[plan.action]})</h2>
            <p className="dialog-message-detail">
              {localize("mcp.preflight.fromSource", "From {0}", plan.sourceName)} ({plan.sourceKind === "remote" ? localize("mcp.preflight.remoteSource", "Remote Source") : plan.sourceKind === "local" ? localize("mcp.preflight.localDir", "Local Directory") : localize("mcp.preflight.unknownSource", "Unknown Source")})
              {plan.takeover ? ` · ${localize("mcp.preflight.takeoverHint", "Will take over \"{0}\"", plan.takeover.capabilityLabel)}` : ""}
            </p>
            <div className={styles.body} style={{ marginTop: 12 }}>
              {blocked && (
                <div className={styles.group}>
                  <span className={styles.groupLabel}>{localize("mcp.preflight.cannotInstall", "Cannot Install")}</span>
                  <PreflightItems items={plan.blockers} />
                </div>
              )}
              {plan.risks.length > 0 && (
                <div className={styles.group}>
                  <span className={styles.groupLabel}>{localize("mcp.preflight.confirmFirst", "Please Confirm ({0})", plan.risks.length)}</span>
                  <PreflightItems items={plan.risks} />
                </div>
              )}
              <div className={styles.group}>
                <span className={styles.groupLabel}>{localize("mcp.preflight.whatWillHappen", "What Will Happen")}</span>
                <PreflightItems items={plan.facts} />
              </div>
            </div>
          </div>
        </div>

        <div className="dialog-buttons-row">
          <div className="dialog-buttons">
            <button type="button" className="btn btn--ghost" onClick={onCancel} data-testid="install-preflight-cancel">
              {localize("common.cancel", "Cancel")}
            </button>
            <button
              type="button"
              ref={confirmRef}
              className={`btn ${plan.risks.some((risk) => risk.level === "danger") ? "btn--danger" : "btn--primary"}`}
              onClick={onConfirm}
              disabled={blocked}
              data-testid="install-preflight-confirm"
            >
              {blocked
                ? localize("mcp.preflight.cannotInstall", "Cannot Install")
                : plan.action === "upgrade"
                  ? localize("mcp.preflight.upgrade", "Upgrade")
                  : plan.action === "reinstall"
                    ? localize("mcp.preflight.reinstall", "Reinstall")
                    : localize("mcp.preflight.install", "Install")}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
