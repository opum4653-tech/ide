/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/contrib/terminal/browser/terminalView.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { useAgentRuntimeConfig } from "@app/ui-contract/pi-client";
import { getTerminalService } from "../browser/terminalService.js";
import { TerminalTabbedView } from "../browser/terminalTabbedView.js";

export interface TerminalViewHostProps {
  open: boolean;
  cwd?: string;
  onClose?: () => void;
}

/**
 * Thin React host mounting VS Code's official TerminalTabbedView into the workbench layout.
 */
export function TerminalViewHost({ open, cwd, onClose }: TerminalViewHostProps) {
  const terminalHintEnabled = useAgentRuntimeConfig().terminalHint;
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<TerminalTabbedView | null>(null);
  const onCloseRef = useRef(onClose);
  const [terminalError, setTerminalError] = useState<string | null>(null);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      setTerminalError(null);
      if (viewRef.current) {
        viewRef.current.dispose();
        viewRef.current = null;
      }
      return;
    }

    const host = hostRef.current;
    if (!host) return;
    const service = getTerminalService();
    service.setDefaultCwd(cwd);

    if (!viewRef.current) {
      const view = new TerminalTabbedView(host, service, {
        defaultCwd: cwd,
        onClose: () => onCloseRef.current?.(),
      });
      viewRef.current = view;
      void service
        .getActiveOrCreateInstance(cwd)
        .then((instance) => {
          setTerminalError(null);
          requestAnimationFrame(() => {
            view.layout();
            instance.focus(true);
          });
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          setTerminalError(msg.replace(/^Error:\s*/u, ""));
        });
    } else {
      viewRef.current.layout();
      service.activeInstance?.focus(true);
    }
  }, [open, cwd]);

  useEffect(() => {
    return () => {
      if (viewRef.current) {
        viewRef.current.dispose();
        viewRef.current = null;
      }
    };
  }, []);

  if (!open) {
    return null;
  }

  const showWorktreeHint = terminalHintEnabled && Boolean(cwd && /worktree/i.test(cwd));

  return (
    <div className="vscode-terminal-host-shell" data-testid="terminal-host-shell">
      {showWorktreeHint ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "4px 10px",
            fontSize: "var(--wb-font-size-xs)",
            color: "var(--wb-text-weak)",
            borderBottom: "1px solid var(--wb-border-default)",
            background: "var(--wb-bg-elevated)",
          }}
        >
          <span>Agent active in git worktree: {cwd}</span>
          <button
            type="button"
            className="settings-btn"
            onClick={() => window.dispatchEvent(new CustomEvent("app:open-folder", { detail: { path: cwd } }))}
          >
            Open worktree
          </button>
        </div>
      ) : null}
      {terminalError ? (
        <div className="vscode-terminal-host-error" role="alert">
          Terminal unavailable: {terminalError}
        </div>
      ) : null}
      <div ref={hostRef} className="monaco-workbench vscode-terminal-workbench-host" />
    </div>
  );
}
