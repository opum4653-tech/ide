/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function ChatViewEmptyState() {
  return (
    <div className="chatview__empty-state" role="status">
      <h2 className="chatview__empty-state-title">What would you like to work on?</h2>
      <p className="chatview__empty-state-subtitle">
        Describe a task, ask a question, or explore your project.
      </p>
    </div>
  );
}
