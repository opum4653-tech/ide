/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { InstallPreflight, PreflightItem, PreflightLevel } from "./installPreflight";
import styles from "./InstallPreflightDialog.module.css";

const LEVEL_CLASS: Record<PreflightLevel, string> = {
  info: styles.itemInfo,
  warning: styles.itemWarning,
  danger: styles.itemDanger,
};

const ACTION_LABEL: Record<InstallPreflight["action"], string> = {
  install: "全新安装",
  upgrade: "升级",
  reinstall: "重新安装",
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

  return createPortal(

    <div
      className={styles.overlay}
      data-testid="install-preflight"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        className={styles.panel}
        role="alertdialog"
        aria-modal="true"
        aria-label={`安装 ${target}`}
      >
        <div>
          <p className={styles.eyebrow}>安装预检 · {ACTION_LABEL[plan.action]}</p>
          <h2 className={styles.title}>{target}</h2>
          <p className={styles.subtitle}>
            来自 {plan.sourceName}({plan.sourceKind === "remote" ? "远程源" : plan.sourceKind === "local" ? "本机目录" : "未知来源"})
            {plan.takeover ? ` · 安装后接管「${plan.takeover.capabilityLabel}」` : ""}
          </p>
        </div>
        <div className={styles.body}>
          {blocked && (
            <div className={styles.group}>
              <span className={styles.groupLabel}>无法安装</span>
              <PreflightItems items={plan.blockers} />
            </div>
          )}
          {plan.risks.length > 0 && (
            <div className={styles.group}>
              <span className={styles.groupLabel}>请先确认({plan.risks.length})</span>
              <PreflightItems items={plan.risks} />
            </div>
          )}
          <div className={styles.group}>
            <span className={styles.groupLabel}>这次会发生什么</span>
            <PreflightItems items={plan.facts} />
          </div>
        </div>
        <div className={styles.footer}>
          <span className={styles.hint}>按 Esc 取消</span>
          <button type="button" className={styles.cancel} onClick={onCancel} data-testid="install-preflight-cancel">
            取消
          </button>
          <button
            type="button"
            ref={confirmRef}
            className={`${styles.confirm}${plan.risks.some((risk) => risk.level === "danger") ? ` ${styles.confirmDanger}` : ""}`}
            onClick={onConfirm}
            disabled={blocked}
            data-testid="install-preflight-confirm"
          >
            {blocked ? "无法安装" : plan.action === "upgrade" ? "升级" : plan.action === "reinstall" ? "重新安装" : "安装"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
