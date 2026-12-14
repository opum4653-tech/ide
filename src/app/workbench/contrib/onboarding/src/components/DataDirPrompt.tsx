/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { localize } from "@app/nls";
import { Modal } from "@app/ui-primitives";

import styles from "../styles/DataDirPrompt.module.css";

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
  title,
  description,
  confirmLabel,
  placeholder = "/Users/you/App",
  className,
}: DataDirPromptProps) {
  const resolvedTitle = title ?? localize("onboarding.dataDir.title", "Where should App store files?");
  const resolvedDescription = description ?? localize("onboarding.dataDir.description", "Sessions, workspace files, and artifacts will be saved in this directory. You can change it anytime in Settings.");
  const resolvedConfirmLabel = confirmLabel ?? localize("onboarding.dataDir.confirm", "Use this directory");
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
      setLocalError(localize("onboarding.dataDir.emptyError", "Please select or enter a directory"));
      return;
    }
    setLocalError(null);
    onSubmit(trimmed);
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onCancel?.();
      }}
      unstyledBody
      className={className ? `${styles.card} ${className}` : styles.card}
      ariaLabel={resolvedTitle}
    >
      <div data-testid="data-dir-prompt">
        <h2 className={styles.title}>{resolvedTitle}</h2>
        <p className={styles.description}>{resolvedDescription}</p>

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

        <label className={styles.fieldLabel} htmlFor="app-data-dir">
          {localize("onboarding.dataDir.fieldLabel", "Data directory")}
        </label>
        <input
          id="app-data-dir"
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

        <p className={styles.note}>{localize("onboarding.dataDir.localNote", "Everything stays on this device; App never uploads your files.")}</p>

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
              {localize("onboarding.dataDir.later", "Maybe later")}
            </button>
          )}
          <button
            type="button"
            className={styles.primary}
            onClick={handleSubmit}
            disabled={busy}
            data-testid="data-dir-submit"
          >
            {busy ? localize("onboarding.dataDir.saving", "Saving...") : resolvedConfirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
