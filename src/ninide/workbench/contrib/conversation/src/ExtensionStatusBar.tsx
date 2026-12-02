/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";

export type ExtensionStatus = "loaded" | "failed" | "unloaded";

export interface ExtensionStatusEntry {
  id: string;
  name?: string;
  status: ExtensionStatus;
  error?: string;
}

export interface ExtensionStatusBarProps {
   
  extensions: ExtensionStatusEntry[];
   
  onInspect?: (id: string) => void;
  className?: string;
}

export function ExtensionStatusBar({ extensions, onInspect, className }: ExtensionStatusBarProps) {
  const loaded = extensions.filter((e) => e.status === "loaded").length;
  const failed = extensions.filter((e) => e.status === "failed").length;
  const unloaded = extensions.filter((e) => e.status === "unloaded").length;

  return (
    <div
      className={"extension-status-bar" + (className ? ` ${className}` : "")}
      role="status"
      aria-label="Extension status"
      data-testid="extension-status-bar"
    >
      <span className="extension-status-bar__summary" data-testid="extension-status-summary">
        {extensions.length === 0
          ? "No extensions"
          : `${loaded} loaded${failed ? ` · ${failed} failed` : ""}${unloaded ? ` · ${unloaded} unloaded` : ""}`}
      </span>
      {failed > 0 && (
        <ul className="extension-status-bar__list" data-testid="extension-status-failed">
          {extensions
            .filter((e) => e.status === "failed")
            .map((e) => (
              <li key={e.id} className="extension-status-bar__item">
                <button
                  type="button"
                  className="extension-status-bar__item-button"
                  title={e.error ?? e.name ?? e.id}
                  onClick={() => onInspect?.(e.id)}
                  data-testid={`extension-status-failed-${e.id}`}
                >
                  {statusIcon(e.status)}
                  <span>{e.name ?? e.id}</span>
                </button>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

function statusIcon(status: ExtensionStatus): ReactNode {
  switch (status) {
    case "loaded":
      return <span className="extension-status-bar__dot extension-status-bar__dot--ok" aria-hidden="true" />;
    case "failed":
      return <span className="extension-status-bar__dot extension-status-bar__dot--err" aria-hidden="true" />;
    case "unloaded":
      return <span className="extension-status-bar__dot extension-status-bar__dot--off" aria-hidden="true" />;
  }
}
