/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { localize } from "@ninide/nls";

import styles from "../styles/WhatsNewCard.module.css";

export interface WhatsNewItem {
  title: string;
  description?: string;
}

export interface WhatsNewCardProps {
   
  version: string;
   
  releasedAt?: string;
  items: WhatsNewItem[];
   
  onDismiss(remember: boolean): void;
  onOpenChangelog?(): void;
  title?: string;
   
  defaultRemember?: boolean;
  className?: string;
}

export function WhatsNewCard({
  version,
  releasedAt,
  items,
  onDismiss,
  onOpenChangelog,
  title,
  defaultRemember = false,
  className,
}: WhatsNewCardProps) {
  const resolvedTitle = title ?? localize("onboarding.whatsNew.title", "What's new");
  const [remember, setRemember] = useState(defaultRemember);

  return (
    <div
      className={className ? `${styles.root} ${className}` : styles.root}
      data-testid="whats-new-card"
      role="dialog"
      aria-label={`${resolvedTitle} ${version}`}
    >
      <header className={styles.head}>
        <div>
          <h3 className={styles.title}>{resolvedTitle}</h3>
          <p className={styles.version} data-testid="whats-new-version">
            v{version}
            {releasedAt ? ` · ${releasedAt}` : ""}
          </p>
        </div>
        <button
          type="button"
          className={styles.close}
          onClick={() => onDismiss(remember)}
          aria-label={localize("onboarding.whatsNew.closeAria", "Close release summary")}
          data-testid="whats-new-close"
        >
          ×
        </button>
      </header>

      <ul className={styles.items} data-testid="whats-new-items">
        {items.map((item, i) => (
          <li key={`${item.title}-${i}`} className={styles.item} data-testid="whats-new-item">
            <span className={styles.bullet} aria-hidden="true">
              ◆
            </span>
            <div className={styles.itemBody}>
              <span className={styles.itemTitle}>{item.title}</span>
              {item.description && (
                <span className={styles.itemDescription}>{item.description}</span>
              )}
            </div>
          </li>
        ))}
        {items.length === 0 && (
          <li className={styles.empty} data-testid="whats-new-empty">
            {localize("onboarding.whatsNew.empty", "This release mainly includes stability improvements.")}
          </li>
        )}
      </ul>

      <footer className={styles.footer}>
        <label className={styles.remember}>
          <input
            type="checkbox"
            checked={remember}
            onChange={(event) => setRemember(event.target.checked)}
            data-testid="whats-new-remember"
          />
          {localize("onboarding.whatsNew.dontShowAgain", "Don't show again")}
        </label>
        <div className={styles.actions}>
          {onOpenChangelog && (
            <button
              type="button"
              className={styles.ghost}
              onClick={onOpenChangelog}
              data-testid="whats-new-changelog"
            >
              {localize("onboarding.whatsNew.fullChangelog", "Full changelog")}
            </button>
          )}
          <button
            type="button"
            className={styles.primary}
            onClick={() => onDismiss(remember)}
            data-testid="whats-new-dismiss"
          >
            {localize("onboarding.whatsNew.gotIt", "Got it")}
          </button>
        </div>
      </footer>
    </div>
  );
}
