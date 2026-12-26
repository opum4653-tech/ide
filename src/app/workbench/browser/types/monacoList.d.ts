/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

declare module "monaco-editor/esm/vs/base/browser/ui/list/listWidget" {
  export interface IListVirtualDelegate<T> {
    getHeight(element: T): number;
    getTemplateId(element: T): string;
  }

  export interface IListRenderer<T, TTemplateData> {
    readonly templateId: string;
    renderTemplate(container: HTMLElement): TTemplateData;
    renderElement(element: T, index: number, templateData: TTemplateData, height: number | undefined): void;
    disposeTemplate(templateData: TTemplateData): void;
    disposeElement?(element: T, index: number, templateData: TTemplateData, height: number | undefined): void;
  }

  export interface IListEvent<T> {
    readonly elements: T[];
    readonly indexes: number[];
  }

  export class List<T> {
    readonly length: number;
    readonly onDidChangeSelection: (listener: (event: IListEvent<T>) => unknown, thisArgs?: unknown) => { dispose(): void };
    readonly onDidChangeFocus: (listener: (event: IListEvent<T>) => unknown, thisArgs?: unknown) => { dispose(): void };
    constructor(
      user: string,
      container: HTMLElement,
      virtualDelegate: IListVirtualDelegate<T>,
      renderers: IListRenderer<T, unknown>[],
      options?: Record<string, unknown>,
    );
    splice(start: number, deleteCount: number, elements?: readonly T[]): void;
    setSelection(indexes: number[], browserEvent?: unknown): void;
    getSelection(): number[];
    getFocus(): number[];
    setFocus(indexes: number[], browserEvent?: unknown): void;
    element(index: number): T | undefined;
    rerender(): void;
    layout(height?: number, width?: number): void;
    dispose(): void;
  }
}

declare module "monaco-editor/esm/vs/base/browser/ui/actionbar/actionbar" {
  export class ActionBar {
    readonly domNode: HTMLElement;
    constructor(container: HTMLElement, options?: Record<string, unknown>);
    push(item: unknown, options?: Record<string, unknown>): void;
    clear(): void;
    dispose(): void;
  }
}

declare module "monaco-editor/esm/vs/base/common/actions" {
  export class Action {
    constructor(
      id: string,
      label?: string,
      cssClass?: string,
      enabled?: boolean,
      actionCallback?: () => unknown,
    );
  }
}
