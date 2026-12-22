/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useEffect, useState, type ReactNode } from "react";
import { invoke, listenSafe } from "@app/platform/electron-api";
import styles from "../styles/StatusBar.module.css";
import { BackgroundSessionsMenu } from "./BackgroundSessionsMenu";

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

interface CustomStatusLine {
  text: string;
  padding: number;
}

function StatusBarImpl({
  left = [],
  right = [],
  renderLeft,
  renderRight,
  className,
}: StatusBarProps) {
  const [customStatus, setCustomStatus] = useState<CustomStatusLine>({ text: "", padding: 0 });

  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;
    const apply = (next: { text?: string; padding?: number } | undefined) => {
      if (disposed || !next) return;
      setCustomStatus({ text: next.text ?? "", padding: typeof next.padding === "number" ? next.padding : 0 });
    };
    void invoke<{ text?: string; padding?: number }>("statusLine:update", {})
      .then(apply)
      .catch(() => undefined);
    void listenSafe<{ text?: string; padding?: number }>("app://statusline-changed", (event) => apply(event.payload))
      .then((cleanup) => {
        if (disposed) cleanup?.();
        else stop = cleanup ?? undefined;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      stop?.();
    };
  }, []);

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
      {customStatus.text ? (
        <span
          className={styles.item}
          data-testid="custom-status-line"
          title={customStatus.text}
          style={{ paddingLeft: 6 + customStatus.padding * 4, paddingRight: 6 + customStatus.padding * 4 }}
        >
          <span className={styles.label}>{customStatus.text}</span>
        </span>
      ) : null}
      <BackgroundSessionsMenu />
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
