/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState } from "react";
import { FolderOpen, GitBranch, Terminal } from "lucide-react";
import { ModalBody, ModalFooter, ModalHead, ModalShell } from "@ninide/ui-dialogs";
import {
  cloneRepository,
  connectViaSsh,
  deriveRepoFolderName,
  pickCloneParentDirectory,
} from "./startupActions";

export type StartupActionModalMode = "clone" | "ssh" | null;

export interface StartupActionModalProps {
  mode: StartupActionModalMode;
  onClose: () => void;
  onOpenWorkspace: (workspacePath: string) => void;
}

export function StartupActionModal({ mode, onClose, onOpenWorkspace }: StartupActionModalProps) {
  const [repoUrl, setRepoUrl] = useState("");
  const [parentDir, setParentDir] = useState("");
  const [folderName, setFolderName] = useState("");
  const [folderNameTouched, setFolderNameTouched] = useState(false);

  const [sshHost, setSshHost] = useState("");
  const [sshUser, setSshUser] = useState("");
  const [sshPort, setSshPort] = useState("22");
  const [sshRemotePath, setSshRemotePath] = useState("");

  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [statusText, setStatusText] = useState<string | null>(null);

  useEffect(() => {
    setBusy(false);
    setErrorText(null);
    setStatusText(null);
  }, [mode]);

  if (!mode) return null;

  const handleRepoUrlChange = (value: string) => {
    setRepoUrl(value);
    if (!folderNameTouched) {
      setFolderName(deriveRepoFolderName(value));
    }
  };

  const handlePickParent = async () => {
    const selected = await pickCloneParentDirectory();
    if (selected) {
      setParentDir(selected);
    }
  };

  const handleCloneSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!repoUrl.trim() || !parentDir.trim()) {
      setErrorText("Please enter a repository URL and select a destination folder.");
      return;
    }
    setBusy(true);
    setErrorText(null);
    setStatusText("Cloning repository...");
    try {
      const result = await cloneRepository({
        repoUrl,
        parentDir,
        ...(folderName.trim() ? { folderName: folderName.trim() } : {}),
      });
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

  const handleSshAction = async (openTerminal: boolean) => {
    if (!sshHost.trim()) {
      setErrorText("Please enter an SSH host.");
      return;
    }
    const parsedPort = Number.parseInt(sshPort.trim() || "22", 10);
    if (!Number.isFinite(parsedPort) || parsedPort < 1 || parsedPort > 65535) {
      setErrorText("SSH port must be between 1 and 65535.");
      return;
    }
    setBusy(true);
    setErrorText(null);
    setStatusText(openTerminal ? "Launching SSH terminal..." : `Testing connection to ${sshHost.trim()}...`);
    try {
      const result = await connectViaSsh({
        host: sshHost,
        user: sshUser,
        port: parsedPort,
        remotePath: sshRemotePath,
        openTerminal,
      });
      if (!result.ok) {
        setStatusText(null);
        setErrorText(
          result.needsInteractiveAuth
            ? `${result.error ?? "Authentication required."} Use "Open SSH Terminal" for interactive login.`
            : (result.error ?? "SSH connection failed."),
        );
        return;
      }
      setStatusText(
        result.launchedTerminal
          ? `Opened interactive SSH terminal for ${result.target}:${result.port}.`
          : `Connected to ${result.target}:${result.port}${result.output ? ` — ${result.output}` : ""}`,
      );
    } catch (error) {
      setStatusText(null);
      setErrorText(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open={Boolean(mode)}
      size="md"
      ariaLabel={mode === "clone" ? "Clone repository" : "Connect via SSH"}
      busy={busy}
      onClose={onClose}
    >
      <ModalHead
        icon={mode === "clone" ? <GitBranch size={16} /> : <Terminal size={16} />}
        title={mode === "clone" ? "Clone repository" : "Connect via SSH"}
        onClose={busy ? undefined : onClose}
      />
      {mode === "clone" ? (
        <form onSubmit={(event) => void handleCloneSubmit(event)}>
          <ModalBody divided>
            <div className="startup-action-form">
              <label className="startup-action-form__field">
                <span className="startup-action-form__label">Repository URL</span>
                <input
                  type="text"
                  className="startup-action-form__input"
                  placeholder="https://github.com/owner/repo.git"
                  value={repoUrl}
                  onChange={(e) => handleRepoUrlChange(e.target.value)}
                  disabled={busy}
                  autoFocus
                />
              </label>

              <label className="startup-action-form__field">
                <span className="startup-action-form__label">Destination Folder</span>
                <div className="startup-action-form__row">
                  <input
                    type="text"
                    className="startup-action-form__input"
                    placeholder="Select parent directory"
                    value={parentDir}
                    onChange={(e) => setParentDir(e.target.value)}
                    disabled={busy}
                  />
                  <button
                    type="button"
                    className="startup-action-form__browse"
                    onClick={() => void handlePickParent()}
                    disabled={busy}
                  >
                    <FolderOpen size={14} />
                    <span>Browse</span>
                  </button>
                </div>
              </label>

              <label className="startup-action-form__field">
                <span className="startup-action-form__label">Folder Name</span>
                <input
                  type="text"
                  className="startup-action-form__input"
                  placeholder="repo"
                  value={folderName}
                  onChange={(e) => {
                    setFolderNameTouched(true);
                    setFolderName(e.target.value);
                  }}
                  disabled={busy}
                />
              </label>

              {errorText ? <div className="startup-action-form__error">{errorText}</div> : null}
              {statusText ? <div className="startup-action-form__status">{statusText}</div> : null}
            </div>
          </ModalBody>
          <ModalFooter>
            <button type="button" className="startup-action-form__btn" onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button
              type="submit"
              className="startup-action-form__btn startup-action-form__btn--primary"
              disabled={busy}
            >
              {busy ? "Cloning..." : "Clone & Open"}
            </button>
          </ModalFooter>
        </form>
      ) : (
        <>
          <ModalBody divided>
            <div className="startup-action-form">
              <div className="startup-action-form__split">
                <label className="startup-action-form__field">
                  <span className="startup-action-form__label">Host</span>
                  <input
                    type="text"
                    className="startup-action-form__input"
                    placeholder="192.168.1.50 or server.example.com"
                    value={sshHost}
                    onChange={(e) => setSshHost(e.target.value)}
                    disabled={busy}
                    autoFocus
                  />
                </label>
                <label className="startup-action-form__field startup-action-form__field--port">
                  <span className="startup-action-form__label">Port</span>
                  <input
                    type="text"
                    className="startup-action-form__input"
                    value={sshPort}
                    onChange={(e) => setSshPort(e.target.value)}
                    disabled={busy}
                  />
                </label>
              </div>

              <label className="startup-action-form__field">
                <span className="startup-action-form__label">Username (optional)</span>
                <input
                  type="text"
                  className="startup-action-form__input"
                  placeholder="root / ubuntu"
                  value={sshUser}
                  onChange={(e) => setSshUser(e.target.value)}
                  disabled={busy}
                />
              </label>

              <label className="startup-action-form__field">
                <span className="startup-action-form__label">Remote Path (optional)</span>
                <input
                  type="text"
                  className="startup-action-form__input"
                  placeholder="/home/ubuntu/workspace"
                  value={sshRemotePath}
                  onChange={(e) => setSshRemotePath(e.target.value)}
                  disabled={busy}
                />
              </label>

              {errorText ? <div className="startup-action-form__error">{errorText}</div> : null}
              {statusText ? <div className="startup-action-form__status">{statusText}</div> : null}
            </div>
          </ModalBody>
          <ModalFooter>
            <button type="button" className="startup-action-form__btn" onClick={onClose} disabled={busy}>
              Close
            </button>
            <button
              type="button"
              className="startup-action-form__btn"
              onClick={() => void handleSshAction(false)}
              disabled={busy}
            >
              Test Connection
            </button>
            <button
              type="button"
              className="startup-action-form__btn startup-action-form__btn--primary"
              onClick={() => void handleSshAction(true)}
              disabled={busy}
            >
              Open SSH Terminal
            </button>
          </ModalFooter>
        </>
      )}
    </ModalShell>
  );
}
