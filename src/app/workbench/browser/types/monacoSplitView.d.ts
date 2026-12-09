/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

declare module "monaco-editor/esm/vs/base/common/event" {
  export type Event<T> = (listener: (e: T) => unknown, thisArgs?: unknown) => { dispose(): void };
  export namespace Event {
    export const None: Event<never>;
  }
}

declare module "monaco-editor/esm/vs/base/browser/ui/splitview/splitview" {
  import type { Event } from "monaco-editor/esm/vs/base/common/event";

  export interface ISplitViewView {
    readonly element: HTMLElement;
    readonly minimumSize: number;
    readonly maximumSize: number;
    readonly onDidChange: Event<number | undefined>;
    readonly priority?: number;
    readonly proportionalLayout?: boolean;
    readonly snap?: boolean;
    layout(size: number, offset: number, context?: unknown): void;
    setVisible?(visible: boolean): void;
  }

  export interface ISplitViewStyles {
    readonly separatorBorder: {
      isTransparent(): boolean;
      toString(): string;
    };
  }

  export interface IViewDescriptor {
    readonly view: ISplitViewView;
    readonly size: number | { type: "distribute" } | { type: "split"; index: number };
    readonly visible?: boolean;
  }

  export interface ISplitViewDescriptor {
    readonly size: number;
    readonly views: IViewDescriptor[];
  }

  export interface ISplitViewOptions {
    readonly orientation?: 0 | 1;
    readonly proportionalLayout?: boolean;
    readonly scrollbarVisibility?: number;
    readonly styles?: ISplitViewStyles;
    readonly descriptor?: ISplitViewDescriptor;
  }

  export namespace Sizing {
    export const Distribute: { type: "distribute" };
    export function Split(index: number): { type: "split"; index: number };
    export function Auto(index: number): { type: "auto"; index: number };
  }

  export class SplitView {
    readonly el: HTMLElement;
    readonly orientation: 0 | 1;
    readonly onDidSashChange: Event<number>;
    readonly onDidSashReset: Event<number>;
    constructor(container: HTMLElement, options?: ISplitViewOptions);
    addView(
      view: ISplitViewView,
      size: number | { type: "distribute" } | { type: "split"; index: number },
      index?: number,
      skipLayout?: boolean,
    ): void;
    layout(size: number, layoutContext?: unknown): void;
    distributeViewSizes(): void;
    resizeView(index: number, size: number): void;
    getViewSize(index: number): number;
    dispose(): void;
  }
}
