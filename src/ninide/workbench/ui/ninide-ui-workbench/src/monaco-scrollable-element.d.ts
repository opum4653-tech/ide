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
