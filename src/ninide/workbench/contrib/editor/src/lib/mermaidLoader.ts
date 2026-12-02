/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

type MermaidApi = (typeof import("mermaid"))["default"];

let cached: Promise<MermaidApi> | null = null;

export function loadMermaid(): Promise<MermaidApi> {
  if (!cached) {
    cached = import("mermaid").then((mod) => {
       
      const mermaid = ((mod as unknown as { default?: MermaidApi }).default ??
        mod) as MermaidApi;
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "default",
        fontFamily: "var(--wb-font, sans-serif)",
      });
      return mermaid;
    });
  }
  return cached;
}

export function resetMermaidLoader(): void {
  cached = null;
}
