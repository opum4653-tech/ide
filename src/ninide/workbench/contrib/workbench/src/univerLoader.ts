/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface UniverHandle {
  univer: { dispose(): void };
  univerAPI: {
    createWorkbook?: (data: unknown) => unknown;
    createUniverDoc?: (data: unknown) => unknown;
    dispose?: () => void;
  };
}

export interface UniverSheetRuntime {
  create(container: HTMLElement, workbookData: unknown): UniverHandle;
}

export interface UniverDocRuntime {
  create(container: HTMLElement, documentData: unknown): UniverHandle;
}

let sheetRuntime: Promise<UniverSheetRuntime> | null = null;
let docRuntime: Promise<UniverDocRuntime> | null = null;

export function loadUniverSheet(): Promise<UniverSheetRuntime> {
  if (!sheetRuntime) {
    sheetRuntime = (async () => {
      const [{ createUniver, LocaleType, mergeLocales }, { UniverSheetsCorePreset }, zhCN] =
        await Promise.all([
          import("@univerjs/presets"),
          import("@univerjs/preset-sheets-core"),
          import("@univerjs/preset-sheets-core/locales/zh-CN"),
          import("@univerjs/preset-sheets-core/lib/index.css"),
        ]);
      return {
        create(container, workbookData) {
          const handle = createUniver({
            locale: LocaleType.ZH_CN,
            locales: { [LocaleType.ZH_CN]: mergeLocales(zhCN.default ?? zhCN) },
            presets: [UniverSheetsCorePreset({ container })],
          }) as unknown as UniverHandle;
          handle.univerAPI.createWorkbook?.(workbookData);
          return handle;
        },
      };
    })();
  }
  return sheetRuntime;
}

export function loadUniverDoc(): Promise<UniverDocRuntime> {
  if (!docRuntime) {
    docRuntime = (async () => {
      const [{ createUniver, LocaleType, mergeLocales }, { UniverDocsCorePreset }, zhCN] =
        await Promise.all([
          import("@univerjs/presets"),
          import("@univerjs/preset-docs-core"),
          import("@univerjs/preset-docs-core/locales/zh-CN"),
          import("@univerjs/preset-docs-core/lib/index.css"),
        ]);
      return {
        create(container, documentData) {
          const handle = createUniver({
            locale: LocaleType.ZH_CN,
            locales: { [LocaleType.ZH_CN]: mergeLocales(zhCN.default ?? zhCN) },
            presets: [UniverDocsCorePreset({ container })],
          }) as unknown as UniverHandle;
          handle.univerAPI.createUniverDoc?.(documentData);
          return handle;
        },
      };
    })();
  }
  return docRuntime;
}
