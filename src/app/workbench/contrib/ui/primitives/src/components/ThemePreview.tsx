/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo, type ReactNode } from "react";

export interface ThemePreviewToken {
   
  id: string;
   
  label: string;
   
  value: string;
}

export interface ThemePreviewProps {
   
  tokens: readonly ThemePreviewToken[];
   
  heading?: ReactNode;
   
  className?: string;
}

export function ThemePreview({ tokens, heading, className }: ThemePreviewProps) {
  const stylesheet = useMemo(() => {
    const declarations = tokens.map((token) => `  --preview-${token.id}: ${token.value};`).join("\n");
    return `:root {\n${declarations}\n}`;
  }, [tokens]);

  return (
    <section className={className}>
      {heading}
      <style>{stylesheet}</style>
      {null}
      <ul role="list" className="theme-preview__grid">
        {tokens.map((token) => (
          <li key={token.id} className="theme-preview__item">
            <span
              aria-hidden
              className="theme-preview__swatch"
              style={{ background: `var(--preview-${token.id})` }}
            />
            <small className="theme-preview__id">{token.id}</small>
            <small className="theme-preview__label">{token.label}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}
