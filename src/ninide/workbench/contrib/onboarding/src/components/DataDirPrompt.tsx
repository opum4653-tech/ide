/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";

import styles from "./DataDirPrompt.module.css";

export interface DataDirPromptProps {
   
  initialPath?: string;
   
  defaultPaths?: string[];
  onSubmit(path: string): void;
  onCancel?(): void;
  busy?: boolean;
   
  error?: string;
  title?: string;
  description?: string;
  confirmLabel?: string;
  placeholder?: string;
  className?: string;
}

export function DataDirPrompt({
  initialPath,
  defaultPaths,
  onSubmit,
  onCancel,
  busy = false,
  error,
  title = "NinIDE 把文件放在哪里?",
  description = "会话、工作区文件与产物都会保存在这个目录里。可以随时在设置中更改。",
  confirmLabel = "使用此目录",
  placeholder = "/Users/you/NinIDE",
  className,
}: DataDirPromptProps) {
  const [value, setValue] = useState(() => initialPath ?? defaultPaths?.[0] ?? "");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (initialPath !== undefined) setValue(initialPath);
  }, [initialPath]);

  const paths = defaultPaths ?? [];
  const shown = error ?? localError;

  function handleSubmit() {
    const trimmed = value.trim();
    if (trimmed.length === 0) {
      setLocalError("请选择或输入一个目录");
      return;
    }
    setLocalError(null);
    onSubmit(trimmed);
  }

  return (
    <div
      className={className ? `${styles.root} ${className}` : styles.root}
      data-testid="data-dir-prompt"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className={styles.card}>
        <h2 className={styles.title}>{title}</h2>
        <p className={styles.description}>{description}</p>

        {paths.length > 0 && (
          <div className={styles.chips} data-testid="data-dir-defaults">
            {paths.map((path) => (
              <button
                key={path}
                type="button"
                className={`${styles.chip} ${path === value ? styles.chipActive : ""}`}
                onClick={() => {
                  setLocalError(null);
                  setValue(path);
                }}
                disabled={busy}
                data-testid="data-dir-default"
              >
                {path}
              </button>
            ))}
          </div>
        )}

        <label className={styles.fieldLabel} htmlFor="ninide-data-dir">
          数据目录
        </label>
        <input
          id="ninide-data-dir"
          className={styles.input}
          value={value}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
          disabled={busy}
          onChange={(event) => {
            setLocalError(null);
            setValue(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              handleSubmit();
            }
          }}
          data-testid="data-dir-input"
        />

        <p className={styles.note}>所有内容都留在这台设备上,NinIDE 不会上传你的文件。</p>

        {shown && (
          <p className={styles.error} role="alert" data-testid="data-dir-error">
            {shown}
          </p>
        )}

        <div className={styles.footer}>
          {onCancel && (
            <button
              type="button"
              className={styles.ghost}
              onClick={onCancel}
              disabled={busy}
              data-testid="data-dir-cancel"
            >
              稍后再说
            </button>
          )}
          <button
            type="button"
            className={styles.primary}
            onClick={handleSubmit}
            disabled={busy}
            data-testid="data-dir-submit"
          >
            {busy ? "保存中…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
