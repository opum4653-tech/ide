/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, type ReactNode } from "react";
import styles from "../styles/StatusBar.module.css";

export interface StatusItem {
   
  key: string;
   
  label: string;
   
  icon?: ReactNode;
   
  glyph?: string;
   
  tone?: "neutral" | "ok" | "warn" | "error" | "busy";
   
  title?: string;
   
  onClick?(): void;

  renderWrapper?(node: ReactNode): ReactNode;
}

export interface StatusBarProps {
  left?: StatusItem[];
  right?: StatusItem[];
   
  renderLeft?(): ReactNode;
   
  renderRight?(): ReactNode;
  className?: string;
}

const TONE_CLASS: Record<NonNullable<StatusItem["tone"]>, string> = {
  neutral: styles.dotNeutral,
  ok: styles.dotOk,
  warn: styles.dotWarn,
  error: styles.dotError,
  busy: styles.dotBusy,
};

function StatusBarImpl({
  left = [],
  right = [],
  renderLeft,
  renderRight,
  className,
}: StatusBarProps) {
  return (
    <div
      className={styles.bar + (className ? " " + className : "")}
      role="status"
      data-testid="status-bar"
    >
      <div className={styles.side}>
        {renderLeft ? renderLeft() : left.map((item) => <Item key={item.key} item={item} />)}
      </div>
      <div className={styles.spacer} />
      <div className={styles.side}>
        {renderRight ? renderRight() : right.map((item) => <Item key={item.key} item={item} />)}
      </div>
    </div>
  );
}

function Item({ item }: { item: StatusItem }) {
  const content = (
    <>
      {item.tone ? <span className={styles.dot + " " + TONE_CLASS[item.tone]} aria-hidden /> : null}
      {item.icon ? <span className={styles.icon} aria-hidden>{item.icon}</span> : null}
      {item.glyph ? <span className={styles.glyph} aria-hidden>{item.glyph}</span> : null}
      <span className={styles.label}>{item.label}</span>
    </>
  );
  if (item.onClick || item.renderWrapper) {
    const buttonNode = (
      <button
        type="button"
        className={styles.item + " " + styles.itemButton}
        onClick={item.onClick}
        title={item.title ?? item.label}
      >
        {content}
      </button>
    );
    return item.renderWrapper ? <>{item.renderWrapper(buttonNode)}</> : buttonNode;
  }
  return (
    <span className={styles.item} title={item.title ?? item.label}>
      {content}
    </span>
  );
}

export const StatusBar = memo(StatusBarImpl);
