/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { SlotMap } from "@app/ui-slots";
export type Locale = "en-US" | string;
export const DEFAULT_LOCALE: Locale = "en-US";
export const SUPPORTED_LOCALES: readonly string[] = ["en-US"] as const;

export type LocaleDictionary = Record<string, unknown>;

export interface LocaleService {
  current(): Locale;
  set(locale: Locale): void;
  subscribe(fn: () => void): () => void;

  t(key: string, params?: Record<string, unknown>): string;

  tIn(locale: Locale, key: string, params?: Record<string, unknown>): string;

  bind(namespace: string): (key: string, params?: Record<string, unknown>) => string;

  register(locale: Locale, namespace: string, dictionary: LocaleDictionary): () => void;

  merge(locale: Locale, dictionary: LocaleDictionary): () => void;

  registerLocale(locale: string, label: string, dictionary?: LocaleDictionary): void;
   
  available(): readonly Locale[];
}

declare module "@app/ui-slots" {
  interface UiRuntimeContext {

    locale: LocaleService;
  }
  interface GlobalStandardProps {
    useLocale(): LocaleService;
  }
  interface SlotMap {
     
    "settings.appearance.language": {
      kind: "single";
      scope: "root";
      owner: { currentLocale: Locale };
    };
  }
}

declare module "@app/cordis" {
  interface Context {
    locale: LocaleService;
  }
}
