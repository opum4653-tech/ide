/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ReactNode } from "react";

export function WorkspacePanel({ children }: { children: ReactNode }) {
  return (
    <div className="app__workspace-panel">
      <div className="app__workspace-main">{children}</div>
    </div>
  );
}
