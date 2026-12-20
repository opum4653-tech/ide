/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { Command } from "cmdk";
import { ModalShell } from "@app/ui-dialogs";
import { parseSshTarget } from "@app/platform/security/command-risk";
import {
  cloneRepository,
  connectViaSsh,
  pickCloneParentDirectory,
} from "./startupActions";

export type StartupActionModalMode = "clone" | "ssh" | null;

export interface StartupActionModalProps {
  mode: StartupActionModalMode;
  onClose: () => void;
  onOpenWorkspace: (workspacePath: string) => void;
}

export function StartupActionModal({ mode, onClose, onOpenWorkspace }: StartupActionModalProps) {
  const [inputValue, setInputValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [statusText, setStatusText] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setInputValue("");
    setBusy(false);
    setErrorText(null);
    setStatusText(null);
    if (mode) {
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [mode]);

  if (!mode) return null;

  const handleCloneConfirm = async () => {
    const repoUrl = inputValue.trim();
    if (!repoUrl) {
      setErrorText("Provide a repository URL to clone.");
      return;
    }
    setErrorText(null);
    const parentDir = await pickCloneParentDirectory();
    if (!parentDir) {
      return;
    }
    setBusy(true);
    setStatusText(`Cloning ${repoUrl}...`);
    try {
      const result = await cloneRepository({ repoUrl, parentDir });
      if (!result.ok || !result.path) {
        setStatusText(null);
        setErrorText(result.error || "Failed to clone repository.");
        return;
      }
      onClose();
      onOpenWorkspace(result.path);
    } catch (error) {
      setStatusText(null);
      setErrorText(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleSshConfirm = async () => {
    const parsed = parseSshTarget(inputValue);
    if (!parsed) {
      setErrorText("Enter a valid SSH target (e.g. user@host or ssh user@host -p 22).");
      return;
    }
    setBusy(true);
    setErrorText(null);
    setStatusText(`Opening SSH terminal for ${parsed.host}:${parsed.port}...`);
    try {
      const result = await connectViaSsh({
        host: parsed.host,
        user: parsed.user,
        port: parsed.port,
        openTerminal: true,
      });
      if (!result.ok) {
        setStatusText(null);
        setErrorText(result.error ?? "SSH connection failed.");
        return;
      }
      onClose();
    } catch (error) {
      setStatusText(null);
      setErrorText(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = () => {
    if (busy) return;
    if (mode === "clone") {
      void handleCloneConfirm();
    } else {
      void handleSshConfirm();
    }
  };

  const trimmed = inputValue.trim();
  const placeholder =
    mode === "clone"
      ? "Provide repository URL or pick a repository source."
      : "Enter SSH Connection Command (e.g. ssh user@host)";

  const helperText =
    errorText ??
    statusText ??
    (mode === "clone"
      ? "Press 'Enter' to choose destination folder or 'Escape' to cancel"
      : "Press 'Enter' to open SSH terminal or 'Escape' to cancel");

  return (
    <ModalShell
      open={Boolean(mode)}
      onClose={onClose}
      closeOnEsc={!busy}
      closeOnBackdrop={!busy}
      busy={busy}
      size="md"
      ariaLabel={mode === "clone" ? "Clone repository" : "Connect via SSH"}
      className="wb-quick-input"
    >
      <Command data-testid="startup-quick-input" shouldFilter={false}>
        <div className="wb-quick-input__header">
          <Command.Input
            ref={inputRef}
            className="wb-quick-input__box"
            placeholder={placeholder}
            value={inputValue}
            disabled={busy}
            autoFocus
            onValueChange={(val) => {
              setInputValue(val);
              if (errorText) setErrorText(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                handleConfirm();
              }
            }}
          />
        </div>

        <div className={`wb-quick-input__message${errorText ? " wb-quick-input__message--error" : ""}`}>
          {helperText}
        </div>

        {trimmed ? (
          <Command.List className="wb-quick-input__list" label={mode === "clone" ? "Clone action" : "SSH action"}>
            <Command.Item
              className="wb-quick-input__row"
              disabled={busy}
              value={trimmed}
              onSelect={handleConfirm}
            >
              <span>
                {mode === "clone" ? `Clone from URL: ${trimmed}` : `Connect to SSH host: ${trimmed}`}
              </span>
              <span className="wb-quick-input__row-detail">Enter</span>
            </Command.Item>
          </Command.List>
        ) : null}
      </Command>
    </ModalShell>
  );
}
