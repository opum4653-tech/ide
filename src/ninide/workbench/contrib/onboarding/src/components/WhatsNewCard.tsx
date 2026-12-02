/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";

import styles from "./WhatsNewCard.module.css";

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
  title = "本次更新",
  defaultRemember = false,
  className,
}: WhatsNewCardProps) {
  const [remember, setRemember] = useState(defaultRemember);

  return (
    <div
      className={className ? `${styles.root} ${className}` : styles.root}
      data-testid="whats-new-card"
      role="dialog"
      aria-label={`${title} ${version}`}
    >
      <header className={styles.head}>
        <div>
          <h3 className={styles.title}>{title}</h3>
          <p className={styles.version} data-testid="whats-new-version">
            v{version}
            {releasedAt ? ` · ${releasedAt}` : ""}
          </p>
        </div>
        <button
          type="button"
          className={styles.close}
          onClick={() => onDismiss(remember)}
          aria-label="关闭更新摘要"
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
            这个版本主要是稳定性改进。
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
          不再显示
        </label>
        <div className={styles.actions}>
          {onOpenChangelog && (
            <button
              type="button"
              className={styles.ghost}
              onClick={onOpenChangelog}
              data-testid="whats-new-changelog"
            >
              完整更新日志
            </button>
          )}
          <button
            type="button"
            className={styles.primary}
            onClick={() => onDismiss(remember)}
            data-testid="whats-new-dismiss"
          >
            知道了
          </button>
        </div>
      </footer>
    </div>
  );
}
