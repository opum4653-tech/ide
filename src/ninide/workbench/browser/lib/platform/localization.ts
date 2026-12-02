/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useState, type ReactNode } from "react";
import { getOrCreateLocaleService } from "@ninide/ui-locale/client";
import enUS from "../../locales/en-US.json";

export type Locale = "en-US" | string;

const service = getOrCreateLocaleService();

service.merge("en-US", enUS as Record<string, unknown>);

export const DEFAULT_LOCALE: Locale = "en-US";
export const SUPPORTED_LOCALES: readonly string[] = ["en-US"] as const;
export { LOCALE_STORAGE_KEY } from "@ninide/ui-locale/client";

export function registerLanguage(locale: string, label: string, dictionary: Record<string, unknown>): void {
  service.registerLocale(locale, label, dictionary);
}

export const l10n = {
  t: (key: string, ...args: Array<string | number | boolean | Record<string, unknown>>): string => {
    if (args.length === 1 && typeof args[0] === "object" && args[0] !== null) {
      return service.t(key, args[0] as Record<string, unknown>);
    }
    const params: Record<string, unknown> = {};
    args.forEach((val, index) => {
      params[String(index)] = val;
    });
    return service.t(key, params);
  },
  uri: undefined,
  bundle: undefined,
};

export function t(key: string, locale?: Locale): string {
  return locale ? service.tIn(locale, key) : service.t(key);
}

export function getLocale(): Locale {
  return service.current();
}

export function setLocale(locale: Locale): void {
  service.set(locale);
}

export function subscribeLocale(fn: (locale: Locale) => void): () => void {
  return service.subscribe(() => fn(service.current()));
}

export function useLocale(): {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: (key: string) => string;
} {
  const [locale, setLocaleState] = useState<Locale>(() => service.current());

  useEffect(() => {
    setLocaleState(service.current());
    return service.subscribe(() => setLocaleState(service.current()));
  }, []);

  return {
    locale,
    setLocale,
    t: (key: string) => service.tIn(locale, key),
  };
}

export function useT(key: string): string {
  const { t: translate } = useLocale();
  return translate(key);
}

export function I18nProvider({ children }: { children: ReactNode }): ReactNode {
  const [, force] = useState(0);
  useEffect(() => service.subscribe(() => force((n) => n + 1)), []);
  return children;
}
