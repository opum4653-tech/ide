/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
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
      <ul role="list" style={{ display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", padding: 0, margin: 0, listStyle: "none" }}>
        {tokens.map((token) => (
          <li key={token.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            <span
              aria-hidden
              style={{
                display: "block",
                height: 32,
                borderRadius: 6,
                background: `var(--preview-${token.id})`,
                border: "1px solid color-mix(in srgb, var(--preview-${token.id}) 60%, transparent)",
              }}
            />
            <small style={{ fontFamily: "monospace" }}>{token.id}</small>
            <small style={{ color: "var(--wb-text-muted, #888)" }}>{token.label}</small>
          </li>
        ))}
      </ul>
    </section>
  );
}
