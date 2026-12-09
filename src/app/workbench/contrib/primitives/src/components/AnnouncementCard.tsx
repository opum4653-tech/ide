/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { ExternalLink, Globe, Infinity as InfinityIcon, Play, Shield, Sparkles, Zap } from "lucide-react";
import { Button } from "./Button";
import { CloseIcon } from "../icons";
import styles from "../styles/AnnouncementCard.module.css";

export type AnnouncementCardIcon =
  | "sparkles"
  | "infinity"
  | "play"
  | "shield"
  | "zap"
  | "globe";

export interface AnnouncementCardItem {
  icon?: AnnouncementCardIcon;
  title: string;
  description: string;
}

export interface AnnouncementCardAction {
  label: string;
  onClick?: () => void;
}

export interface AnnouncementCardProps {
  eyebrow?: string;
  title: string;
  imageUrl?: string;
  items: ReadonlyArray<AnnouncementCardItem>;
  secondaryAction?: AnnouncementCardAction;
  primaryAction?: AnnouncementCardAction;
  onDismiss: () => void;
}

function ItemIcon({ kind }: { kind?: AnnouncementCardIcon }) {
  const props = { size: 15, strokeWidth: 1.8, className: styles.itemIcon, "aria-hidden": true as const };
  switch (kind) {
    case "infinity":
      return <InfinityIcon {...props} />;
    case "play":
      return <Play {...props} />;
    case "shield":
      return <Shield {...props} />;
    case "zap":
      return <Zap {...props} />;
    case "globe":
      return <Globe {...props} />;
    case "sparkles":
    default:
      return <Sparkles {...props} />;
  }
}

export function AnnouncementCard({
  eyebrow,
  title,
  imageUrl,
  items,
  secondaryAction,
  primaryAction,
  onDismiss,
}: AnnouncementCardProps) {
  const closeButton = (
    <button
      type="button"
      className={styles.closeBtn}
      onClick={onDismiss}
      aria-label={`Dismiss announcement: ${title}`}
      title="Close"
    >
      <CloseIcon size={13} aria-hidden="true" />
    </button>
  );

  return (
    <aside className={styles.card} role="region" aria-label={title}>
      {imageUrl ? (
        <div className={styles.banner}>
          <img src={imageUrl} alt="" className={styles.bannerImage} />
          {closeButton}
        </div>
      ) : null}

      <div className={styles.body}>
        <div className={imageUrl ? styles.header : `${styles.header} ${styles.headerNoBanner}`}>
          {!imageUrl ? closeButton : null}
          {eyebrow ? <span className={styles.eyebrow}>{eyebrow}</span> : null}
          <h3 className={styles.title}>{title}</h3>
        </div>

        {items.length > 0 ? (
          <div className={styles.items}>
            {items.map((item, idx) => (
              <div key={`${item.title}-${idx}`} className={styles.item}>
                <ItemIcon kind={item.icon} />
                <div className={styles.itemText}>
                  <div className={styles.itemTitle}>{item.title}</div>
                  <div className={styles.itemDesc}>{item.description}</div>
                </div>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {(secondaryAction || primaryAction) ? (
        <div className={styles.footer}>
          {secondaryAction ? (
            <button
              type="button"
              className={styles.secondaryLink}
              onClick={secondaryAction.onClick}
            >
              <span>{secondaryAction.label}</span>
              <ExternalLink size={12} aria-hidden="true" />
            </button>
          ) : (
            <span />
          )}
          {primaryAction ? (
            <Button variant="primary" size="sm" onClick={primaryAction.onClick}>
              {primaryAction.label}
            </Button>
          ) : null}
        </div>
      ) : null}
    </aside>
  );
}
