/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

declare module "monaco-editor/esm/vs/base/browser/ui/scrollbar/scrollableElement" {
  export class DomScrollableElement {
    constructor(
      element: HTMLElement,
      options?: {
        horizontal?: number;
        verticalScrollbarSize?: number;
        verticalSliderSize?: number;
        useShadows?: boolean;
      },
    );
    getDomNode(): HTMLElement;
    getScrollPosition(): { scrollLeft: number; scrollTop: number };
    scanDomNode(): void;
    setScrollPosition(position: { scrollLeft?: number; scrollTop?: number }): void;
    dispose(): void;
  }
}
