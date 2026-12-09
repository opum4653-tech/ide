/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { localize, setNLSMessages } from "@app/nls";
import { Select } from "@app/ui-primitives";
import type { Locale, LocaleDictionary, LocaleService } from "../controller/index";
import { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "../controller/index";
import enUS from "../dictionaries/en-US.json";
import browserEnUS from "../../../../browser/locales/en-US.json";

export const LOCALE_STORAGE_KEY = "app:locale";

export type { Locale, LocaleService, LocaleDictionary } from "../controller/index";
export { DEFAULT_LOCALE, SUPPORTED_LOCALES } from "../controller/index";

type Dictionary = LocaleDictionary;

const builtins: Record<string, Dictionary> = {
  "en-US": deepMerge(browserEnUS as Dictionary, enUS as Dictionary),
};

function flattenForNls(dict: Dictionary, prefix = "", out: Record<string, string> = {}): Record<string, string> {
  for (const [k, v] of Object.entries(dict)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === "string") out[key] = v;
    else if (v && typeof v === "object" && !Array.isArray(v)) flattenForNls(v as Dictionary, key, out);
  }
  return out;
}

const supportedLocalesList: string[] = ["en-US"];

function isSupported(value: string | null | undefined): value is Locale {
  return !!value && (supportedLocalesList.includes(value) || value in builtins);
}

function lookupKey(dict: Dictionary | undefined, key: string): string | undefined {
  if (!dict || !key) return undefined;
  if (Object.prototype.hasOwnProperty.call(dict, key)) {
    const v = dict[key];
    return typeof v === "string" ? v : undefined;
  }
   
  const parts = key.split(".");
  let cursor: unknown = dict;
  for (const p of parts) {
    if (cursor && typeof cursor === "object" && p in (cursor as Record<string, unknown>)) {
      cursor = (cursor as Record<string, unknown>)[p];
    } else {
      return undefined;
    }
  }
  return typeof cursor === "string" ? cursor : undefined;
}

function interpolate(template: string, params?: Record<string, unknown>): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, name) =>
    params[name] != null ? String(params[name]) : `{${name}}`,
  );
}

function deepMerge(target: Dictionary, source: Dictionary): Dictionary {
  const out: Dictionary = { ...target };
  for (const [key, value] of Object.entries(source)) {
    const prev = out[key];
    if (
      prev &&
      typeof prev === "object" &&
      value &&
      typeof value === "object" &&
      !Array.isArray(prev) &&
      !Array.isArray(value)
    ) {
      out[key] = deepMerge(prev as Dictionary, value as Dictionary);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export interface LocaleStore extends LocaleService {
   
  hasNamespace(locale: Locale, namespace: string): boolean;
   
  __reset(): void;
}

function readStoredLocale(): Locale {
  if (typeof window === "undefined") return DEFAULT_LOCALE;
  try {
    const v = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isSupported(v) ? v : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

function createLocaleStore(): LocaleStore {
  const listeners = new Set<() => void>();
  const namespaces = new Map<string, Dictionary>();
  const merged: Record<string, Dictionary> = { "en-US": {} };
  let current: Locale = readStoredLocale();

  const syncNls = (loc: Locale) => {
    const base = flattenForNls(builtins[loc] ?? builtins["en-US"] ?? {});
    const extra = flattenForNls(merged[loc] ?? {});
    setNLSMessages({ ...base, ...extra }, loc === "en-US" ? "en" : loc);
  };
  syncNls(current);

  const notify = () => {
    syncNls(current);
    for (const fn of listeners) fn();
  };

  const lookup = (locale: Locale, namespace: string | undefined, key: string): string | undefined => {
    if (namespace) {
      const fromNs = lookupKey(namespaces.get(`${locale}:${namespace}`), key);
      if (fromNs !== undefined) return fromNs;
    }
    const fromMerged = lookupKey(merged[locale], key);
    if (fromMerged !== undefined) return fromMerged;
    return lookupKey(builtins[locale], key);
  };

  const resolve = (
    locale: Locale,
    namespace: string | undefined,
    key: string,
    params?: Record<string, unknown>,
  ): string => {
    const direct = lookup(locale, namespace, key);
    if (direct !== undefined) return interpolate(direct, params);
     
    if (locale !== "en-US") {
      const fromFallback = lookup("en-US", namespace, key);
      if (fromFallback !== undefined) return interpolate(fromFallback, params);
    }
    return key;
  };

  const service: LocaleStore = {
    current: () => current,
    set: (locale) => {
      if (!isSupported(locale) || current === locale) return;
      current = locale;
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
        } catch {
           
        }
      }
      notify();
    },
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    t: (key, params) => resolve(current, undefined, key, params),
    tIn: (locale, key, params) => resolve(locale, undefined, key, params),
    bind: (namespace) => (key, params) => resolve(current, namespace, key, params),
    register: (locale, namespace, dictionary) => {
      const id = `${locale}:${namespace}`;
      namespaces.set(id, dictionary);
      notify();
      return () => {
        namespaces.delete(id);
        notify();
      };
    },
    merge: (locale, dictionary) => {
      merged[locale] = deepMerge(merged[locale] || {}, dictionary);
      notify();
      return () => {
         
      };
    },
    registerLocale: (newLocale, label, dictionary) => {
      if (!supportedLocalesList.includes(newLocale)) {
        supportedLocalesList.push(newLocale);
      }
      if (label) {
        LOCALE_LABELS[newLocale] = label;
      }
      if (dictionary) {
        merged[newLocale] = deepMerge(merged[newLocale] || {}, dictionary);
      }
      notify();
    },
    available: () => supportedLocalesList,
    hasNamespace: (locale, namespace) => namespaces.has(`${locale}:${namespace}`),
    __reset: () => {
      namespaces.clear();
      merged["en-US"] = {};
      notify();
    },
  };

  return service;
}

let singleton: LocaleStore | null = null;

export function getOrCreateLocaleService(): LocaleStore {
  if (!singleton) singleton = createLocaleStore();
  return singleton;
}

export function __resetLocaleService(): void {
  singleton = null;
}

const Ctx = createContext<LocaleService | null>(null);

export function I18nProvider({ children, initial }: { children: ReactNode; initial?: Locale }) {
  const store = useMemo(() => {
    const s = getOrCreateLocaleService();
    if (initial) s.set(initial);
    return s;
  }, [initial]);
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useLocale(): LocaleService {
  return useContext(Ctx) ?? getOrCreateLocaleService();
}

export function useT(key: string, params?: Record<string, unknown>): string {
  const locale = useLocale();
  const [value, setValue] = useState(() => locale.t(key, params));
  useEffect(() => {
    setValue(locale.t(key, params));
    return locale.subscribe(() => setValue(locale.t(key, params)));
     
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locale, key, JSON.stringify(params)]);
  return value;
}

export function useLocaleName(): Locale {
  const locale = useLocale();
  const [name, setName] = useState(() => locale.current());
  useEffect(() => {
    setName(locale.current());
    return locale.subscribe(() => setName(locale.current()));
  }, [locale]);
  return name;
}

export const LOCALE_LABELS: Record<string, string> = {
  "en-US": "English",
  "bn-BD": "বাংলা",
  "es-ES": "Español",
  "fr-FR": "Français",
  "de-DE": "Deutsch",
  "ja-JP": "\u65e5\u672c\u8a9e",
  "ko-KR": "한국어",
  "ru-RU": "Русский",
};

export function LanguagePicker({
  className = "settings-select",
  id,
}: {
  className?: string;
  id?: string;
} = {}) {
  const locale = useLocale();
  const current = useLocaleName();
  return (
    <Select
      id={id}
      className={className}
      value={current}
      aria-label={localize("locale.languagePickerAria", "Language")}
      onValueChange={(val) => locale.set(val as Locale)}
    >
      {locale.available().map((code) => (
        <option key={code} value={code}>
          {LOCALE_LABELS[code] ?? code}
        </option>
      ))}
    </Select>
  );
}

export function applyLocale(ctx: Record<string, unknown>): () => void {
  ctx.locale = getOrCreateLocaleService();
  return () => {
    delete ctx.locale;
  };
}
