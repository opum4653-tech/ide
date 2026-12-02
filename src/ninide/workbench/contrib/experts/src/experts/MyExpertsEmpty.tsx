/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function MyExpertsEmpty({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="ec-myempty">
      <div className="ec-myempty-icon" aria-hidden>
        <svg width="56" height="56" viewBox="0 0 24 24" fill="none"
          stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M22 10 12 5 2 10l10 5 10-5Z" />
          <path d="M6 12v5c0 1 2.5 2.5 6 2.5s6-1.5 6-2.5v-5" />
          <path d="M22 10v5" />
        </svg>
      </div>
      <div className="ec-myempty-title">You haven't created any experts yet</div>
      <p className="ec-myempty-hint">Create an expert to share specialized knowledge</p>
      <button type="button" className="ec-myempty-btn" onClick={onCreate}>+ Create expert</button>
    </div>
  );
}
