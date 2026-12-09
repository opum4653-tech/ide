/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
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

function parseSshTarget(raw: string): { host: string; user?: string; port: number } | null {
  let text = raw.trim();
  if (!text) return null;
  if (/^ssh\s+/i.test(text)) {
    text = text.replace(/^ssh\s+/i, "").trim();
  }
  let port = 22;
  const portFlagMatch = text.match(/(?:^|\s)-p\s+(\d+)(?:\s|$)/i);
  if (portFlagMatch) {
    port = Number.parseInt(portFlagMatch[1], 10);
    text = text.replace(portFlagMatch[0], " ").trim();
  }
  const token = text.split(/\s+/)[0] ?? "";
  if (!token) return null;
  let user: string | undefined;
  let hostPart = token;
  const atIdx = token.lastIndexOf("@");
  if (atIdx > 0) {
    user = token.slice(0, atIdx).trim() || undefined;
    hostPart = token.slice(atIdx + 1).trim();
  }
  const colonIdx = hostPart.lastIndexOf(":");
  if (colonIdx > 0 && /^\d+$/.test(hostPart.slice(colonIdx + 1))) {
    port = Number.parseInt(hostPart.slice(colonIdx + 1), 10);
    hostPart = hostPart.slice(0, colonIdx).trim();
  }
  if (!hostPart || !Number.isFinite(port) || port < 1 || port > 65535) {
    return null;
  }
  return { host: hostPart, user, port };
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

  useEffect(() => {
    if (!mode) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [mode, busy, onClose]);

  if (!mode || typeof document === "undefined") return null;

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

  return createPortal(
    <div
      className="wb-quick-input-overlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="wb-quick-input"
        role="dialog"
        aria-label={mode === "clone" ? "Clone repository" : "Connect via SSH"}
        data-testid="startup-quick-input"
      >
        <div className="wb-quick-input__header">
          <input
            ref={inputRef}
            type="text"
            className="wb-quick-input__box"
            placeholder={placeholder}
            value={inputValue}
            disabled={busy}
            autoFocus
            onChange={(event) => {
              setInputValue(event.target.value);
              if (errorText) setErrorText(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                handleConfirm();
              } else if (event.key === "Escape" && !busy) {
                event.preventDefault();
                onClose();
              }
            }}
          />
        </div>

        <div className={`wb-quick-input__message${errorText ? " wb-quick-input__message--error" : ""}`}>
          {helperText}
        </div>

        {trimmed ? (
          <div className="wb-quick-input__list">
            <button
              type="button"
              className="wb-quick-input__row"
              disabled={busy}
              onClick={handleConfirm}
            >
              <span>
                {mode === "clone" ? `Clone from URL: ${trimmed}` : `Connect to SSH host: ${trimmed}`}
              </span>
              <span className="wb-quick-input__row-detail">Enter</span>
            </button>
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
