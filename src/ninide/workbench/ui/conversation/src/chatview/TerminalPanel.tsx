/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted for NinIDE conversation terminal dock using VS Code's TerminalInstance.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef } from "react";
import { TerminalInstance } from "@/ninide/workbench/contrib/terminal/browser/terminalInstance";

export interface TerminalPanelProps {
  cwd?: string;
  theme?: { background: string; foreground: string };
  onRegisterOutputReader?: (reader: (() => string) | null) => void;
}

export function TerminalPanel({ cwd, onRegisterOutputReader }: TerminalPanelProps) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const instance = new TerminalInstance({ cwd });
    instance.attachToElement(host);
    instance.setVisible(true);

    const observer = new ResizeObserver(() => {
      instance.layout({ width: host.clientWidth, height: host.clientHeight });
    });
    observer.observe(host);

    onRegisterOutputReader?.(() => instance.xterm.getBufferText(400));

    return () => {
      onRegisterOutputReader?.(null);
      observer.disconnect();
      instance.dispose();
    };
  }, [cwd, onRegisterOutputReader]);

  return (
    <div className="monaco-workbench terminal-panel" data-testid="terminal-panel">
      <div className="pane-body integrated-terminal" style={{ width: "100%", height: "100%" }}>
        <div ref={hostRef} className="terminal-outer-container" style={{ width: "100%", height: "100%" }} />
      </div>
    </div>
  );
}
