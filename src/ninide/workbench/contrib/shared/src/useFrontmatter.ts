/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";

export interface FrontmatterParseResult {
   
  frontmatter: Record<string, unknown>;
   
  body: string;
}

export interface FrontmatterParseFn {
  (raw: string): Promise<FrontmatterParseResult>;
}

export interface UseFrontmatterOptions {
   
  parse?: FrontmatterParseFn;

  debounceMs?: number;
}

export interface UseFrontmatterResult {
   
  meta: Record<string, string>;
   
  body: string;
   
  loading: boolean;
   
  loaded: boolean;
}

export const defaultFrontmatterParse: FrontmatterParseFn = (raw) => {
  if (typeof window === "undefined") return Promise.resolve({ frontmatter: {}, body: raw });
  const api = (window as unknown as {
    api?: { pi?: { text?: { parseFrontmatter?: FrontmatterParseFn } } };
  }).api;
  const parse = api?.pi?.text?.parseFrontmatter;
  if (typeof parse !== "function") return Promise.resolve({ frontmatter: {}, body: raw });

  return Promise.resolve(parse(raw)).then(
    (result) => ({
      frontmatter: result?.frontmatter ?? {},
      body: result?.body ?? raw,
    }),
    () => ({ frontmatter: {}, body: raw }),
  );
};

export function flattenFrontmatter(
  frontmatter: Record<string, unknown> | null | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(frontmatter ?? {})) {
    if (typeof v === "string") out[k] = v;
    else if (v === null || v === undefined) continue;
    else out[k] = String(v);
  }
  return out;
}

export function useFrontmatter(raw: string, options: UseFrontmatterOptions = {}): UseFrontmatterResult {
  const parse = options.parse ?? defaultFrontmatterParse;
  const debounceMs = options.debounceMs ?? 0;

  const [meta, setMeta] = useState<Record<string, string>>({});
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState<boolean>(Boolean(raw));
  const [loaded, setLoaded] = useState<boolean>(false);

  const tokenRef = useRef(0);
   
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
     
    if (!raw) {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
      tokenRef.current += 1;
      setMeta({});
      setBody("");
      setLoading(false);
      setLoaded(false);
      return;
    }

    const token = ++tokenRef.current;

    const run = () => {
      setLoading(true);
      parse(raw).then((parsed) => {
        if (tokenRef.current !== token) return;  
        setMeta(flattenFrontmatter(parsed?.frontmatter));
        setBody(parsed?.body ?? raw);
        setLoading(false);
        setLoaded(true);
      }).catch(() => {
        if (tokenRef.current !== token) return;
        setMeta({});
        setBody(raw);
        setLoading(false);
        setLoaded(true);
      });
    };

    if (debounceMs > 0) {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(run, debounceMs);
      return () => {
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = null;
      };
    }

    run();
    return () => {

    };
  }, [raw, parse, debounceMs]);

  return { meta, body, loading, loaded };
}
