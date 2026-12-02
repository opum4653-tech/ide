/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function WorkingDot({ size = 10 }: { size?: number }) {
  return (
    <span
      className="working-dot"
      data-testid="working-dot"
      aria-hidden="true"
      style={{ width: size, height: size }}
    >
      <span className="working-dot__halo" />
      <span className="working-dot__core" />
    </span>
  );
}
