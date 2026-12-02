/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/contrib/terminal/browser/terminalView.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef } from "react";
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
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<TerminalTabbedView | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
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
      void service.getActiveOrCreateInstance(cwd).then((instance) => {
        requestAnimationFrame(() => {
          view.layout();
          instance.focus(true);
        });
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

  return <div ref={hostRef} className="monaco-workbench vscode-terminal-workbench-host" />;
}
