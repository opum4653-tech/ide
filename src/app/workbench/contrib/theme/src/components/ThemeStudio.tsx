/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { localize } from "@app/nls";
import { Select } from "@app/ui-primitives";
import { useTheme } from "./client";
import styles from "../styles/ThemeStudio.module.css";

export interface OkLChValue {
  l: number;  
  c: number;  
  h: number;  
}

export interface CustomTheme {
  name: string;
  label: string;
  type: "dark" | "light";
  accent: string;
  font?: string;
  headingFont?: string;
  vars: Record<string, string>;
}

export const CUSTOM_KEY = "app.theme.custom";
export const ACTIVE_CUSTOM_KEY = "app.theme.custom.active";

const OKLCH_RE = /oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)/i;

export function parseOklch(value: string | undefined): OkLChValue | null {
  if (!value) return null;
  const m = value.match(OKLCH_RE);
  if (!m) return null;
  const l = Number(m[1]);
  const c = Number(m[2]);
  const h = Number(m[3]);
  if (![l, c, h].every((n) => Number.isFinite(n))) return null;
  return { l, c, h };
}

export function formatOklch(v: OkLChValue): string {
  return `oklch(${v.l.toFixed(3)} ${v.c.toFixed(3)} ${v.h.toFixed(1)})`;
}

export type ParseCustomThemeResult =
  | { ok: true; theme: CustomTheme }
  | { ok: false; error: string };

export function parseCustomThemeJson(text: string): ParseCustomThemeResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: localize("theme.studio.invalidJson", "Invalid JSON: {0}", err instanceof Error ? err.message : String(err)) };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: localize("theme.studio.topLevelMustBeObject", "Theme JSON root must be an object") };
  }
  const obj = raw as Record<string, unknown>;
  const missing: string[] = [];
  for (const k of ["name", "type", "accent", "vars"]) {
    if (!(k in obj)) missing.push(k);
  }
  if (missing.length) {
    return { ok: false, error: localize("theme.studio.missingFields", "Theme JSON missing fields: {0}", missing.join(", ")) };
  }
  if (obj.type !== "dark" && obj.type !== "light") {
    return { ok: false, error: localize("theme.studio.invalidType", "type must be \"dark\" or \"light\", got {0}", JSON.stringify(obj.type)) };
  }
  if (typeof obj.accent !== "string") {
    return { ok: false, error: localize("theme.studio.accentMustBeString", "accent must be a string") };
  }
  if (!obj.vars || typeof obj.vars !== "object" || Array.isArray(obj.vars)) {
    return { ok: false, error: localize("theme.studio.varsMustBeObject", "vars must be an object (key=token, value=oklch string)") };
  }
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj.vars as Record<string, unknown>)) {
    if (typeof v !== "string") {
      return { ok: false, error: localize("theme.studio.varMustBeString", "vars[\"{0}\"] must be a string", k) };
    }
    vars[k] = v;
  }
  if (typeof obj.name !== "string" || !obj.name.trim()) {
    return { ok: false, error: localize("theme.studio.nameMustBeNonEmpty", "name must be a non-empty string") };
  }
  const theme: CustomTheme = {
    name: obj.name,
    label: typeof obj.label === "string" && obj.label.trim() ? obj.label : obj.name,
    type: obj.type,
    accent: obj.accent,
    vars,
  };
  if (typeof obj.font === "string") theme.font = obj.font;
  if (typeof obj.headingFont === "string") theme.headingFont = obj.headingFont;
  return { ok: true, theme };
}

const TOKEN_GROUPS: Array<{ id: string; label: string; tokens: string[] }> = [
  {
    id: "surface",
    label: "Surface",
    tokens: [
      "--wb-bg-primary",
      "--wb-bg-secondary",
      "--wb-bg-tertiary",
      "--wb-bg-elevated",
    ],
  },
  {
    id: "text",
    label: "Foreground",
    tokens: ["--wb-fg-primary", "--wb-fg-secondary", "--wb-fg-tertiary"],
  },
  {
    id: "line",
    label: "Border",
    tokens: ["--wb-border", "--wb-border-soft"],
  },
  {
    id: "accent",
    label: "Accent",
    tokens: ["--wb-accent", "--wb-accent-soft"],
  },
];

export interface ThemeStudioProps {
   
  initialVars: Record<string, string>;
   
  initialLabel?: string;
   
  onSave?(theme: CustomTheme): void;
  onClose?(): void;
}

export function readCustomThemes(): CustomTheme[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomTheme[]) : [];
  } catch {
    return [];
  }
}

export function writeCustomThemes(themes: CustomTheme[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CUSTOM_KEY, JSON.stringify(themes));
  } catch {
     
  }
}

export function getActiveCustomName(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(ACTIVE_CUSTOM_KEY);
  } catch {
    return null;
  }
}

export function applyCustomVars(vars: Record<string, string>): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  for (const [k, v] of Object.entries(vars)) {
    root.style.setProperty(k, v);
  }
  root.setAttribute("data-theme-name", "custom");
}

export function ThemeStudio({
  initialVars,
  initialLabel = "My Theme",
  onSave,
  onClose,
}: ThemeStudioProps) {
  const [label, setLabel] = useState(initialLabel);
  const [type, setType] = useState<"dark" | "light">("dark");

  const savedRef = useRef(false);

  const hasEditedRef = useRef(false);
  const themeService = useTheme();
  const [draft, setDraft] = useState<Record<string, OkLChValue>>(() => {
    const out: Record<string, OkLChValue> = {};
    for (const group of TOKEN_GROUPS) {
      for (const token of group.tokens) {
        const parsed = parseOklch(initialVars[token]);
        if (parsed) out[token] = parsed;
      }
    }
    return out;
  });

  const originalRef = useRef<Record<string, string>>({ ...initialVars });

  useEffect(() => {
    if (!hasEditedRef.current) return;
    const vars: Record<string, string> = {};
    for (const [token, v] of Object.entries(draft)) vars[token] = formatOklch(v);
    applyCustomVars(vars);
  }, [draft, themeService]);

  useEffect(() => {
    return () => {
      if (savedRef.current) return;

      try {
        themeService.syncDocument();
      } catch {
         
        document.documentElement.removeAttribute("data-theme-name");
      }
    };
  }, [themeService]);

  const updateToken = useCallback((token: string, next: OkLChValue) => {
    hasEditedRef.current = true;
    setDraft((prev) => ({ ...prev, [token]: next }));
  }, []);

  const reset = useCallback(() => {
    const out: Record<string, OkLChValue> = {};
    for (const group of TOKEN_GROUPS) {
      for (const token of group.tokens) {
        const parsed = parseOklch(originalRef.current[token]);
        if (parsed) out[token] = parsed;
      }
    }
    setDraft(out);

    hasEditedRef.current = false;

    try {
      themeService.syncDocument();
    } catch {
       
    }
  }, [themeService]);

  const theme = useMemo<CustomTheme>(() => {
    const vars: Record<string, string> = {};
    for (const [token, v] of Object.entries(draft)) vars[token] = formatOklch(v);
    return {
      name: `custom-${slug(label)}`,
      label,
      type,
      accent: draft["--wb-accent"] ? formatOklch(draft["--wb-accent"]) : "#888888",
      vars,
    };
  }, [draft, label, type]);

  const handleSave = useCallback(() => {
    const existing = readCustomThemes().filter((t) => t.name !== theme.name);
    const next = [...existing, theme];
    writeCustomThemes(next);
    try {
      window.localStorage.setItem(ACTIVE_CUSTOM_KEY, theme.name);
    } catch {
       
    }

    hasEditedRef.current = true;
    try {
      themeService.applyCustomTheme(theme);
    } catch {
       
    }

    savedRef.current = true;

    window.dispatchEvent(
      new CustomEvent("app:custom-themes-updated"),
    );
    onSave?.(theme);
  }, [theme, onSave, themeService]);

  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const handleExport = useCallback(() => {
    const json = JSON.stringify(theme, null, 2);
    const fileName = `${theme.name || "theme"}.json`;
    const lines: string[] = [];

    if (navigator.clipboard?.writeText) {
      lines.push(localize("theme.studio.clipboard", "Clipboard"));
      void navigator.clipboard.writeText(json).catch(() => {
        setExportStatus(localize("theme.studio.exportPartial", "Exported (partial): clipboard failed (permission denied) · File {0}", fileName));
      });
    } else {
      lines.push(localize("theme.studio.clipboardUnavailable", "Clipboard unavailable"));
    }
     
    try {
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      setTimeout(() => URL.revokeObjectURL(url), 1000);
      lines.push(localize("theme.studio.exportFileItem", "File {0}", fileName));
    } catch (err) {
      lines.push(localize("theme.studio.downloadFailed", "Download failed: {0}", err instanceof Error ? err.message : String(err)));
    }
    setExportStatus(localize("theme.studio.exportedSummary", "Exported: {0}", lines.join(" · ")));
  }, [theme]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const handleImportClick = useCallback(() => {
    setImportError(null);
    fileInputRef.current?.click();
  }, []);
  const handleImportFile = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
       
      event.target.value = "";
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = parseCustomThemeJson(text);
        if (!parsed.ok) {
          setImportError(parsed.error);
          return;
        }

        const next: Record<string, OkLChValue> = {};
        for (const group of TOKEN_GROUPS) {
          for (const token of group.tokens) {
            const parsed2 = parseOklch(parsed.theme.vars[token]);
            if (parsed2) next[token] = parsed2;
          }
        }
        setLabel(parsed.theme.label);
        setType(parsed.theme.type);
        setDraft(next);
        hasEditedRef.current = true;
         
        const preview: Record<string, string> = {};
        for (const [token, v] of Object.entries(next)) preview[token] = formatOklch(v);
        applyCustomVars(preview);
        setImportError(null);
      } catch (err) {
        setImportError(localize("theme.studio.readFileFailed", "Failed to read file: {0}", err instanceof Error ? err.message : String(err)));
      }
    },
    [],
  );

  return (
    <div className={styles.root} data-testid="theme-studio">
      <div className={styles.header}>
        <span className={styles.title}>Theme Studio</span>
        <div className={styles.headerRight}>
          {null}
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className={styles.fileInput}
            onChange={handleImportFile}
            data-testid="theme-studio-file-input"
            aria-hidden="true"
            tabIndex={-1}
          />
          <button type="button" className={styles.btnGhost} onClick={reset}>
            {localize("theme.studio.reset", "Reset")}
          </button>
          <button
            type="button"
            className={styles.btnGhost}
            onClick={handleImportClick}
            data-testid="theme-studio-import"
          >
            {localize("theme.studio.importJson", "Import JSON")}
          </button>
          <button type="button" className={styles.btnGhost} onClick={handleExport} data-testid="theme-studio-export">
            {localize("theme.studio.exportJson", "Export JSON")}
          </button>
          <button type="button" className={styles.btn} onClick={handleSave}>
            {localize("theme.studio.save", "Save")}
          </button>
          {onClose ? (
            <button type="button" className={styles.btnGhost} onClick={onClose}>
              {localize("theme.studio.close", "Close")}
            </button>
          ) : null}
        </div>
      </div>
      {importError ? (
        <div
          className={styles.importError}
          role="alert"
          data-testid="theme-studio-import-error"
        >
          {importError}
        </div>
      ) : null}

      {exportStatus ? (
        <div
          className={styles.exportStatus}
          role="status"
          data-testid="theme-studio-export-status"
        >
          {exportStatus}
        </div>
      ) : null}

      <div className={styles.metaRow}>
        <label className={styles.metaField}>
          <span>Name</span>
          <input
            className={styles.textInput}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <div className={styles.metaField}>
          <span>Type</span>
          <Select
            aria-label="Type"
            className={styles.select}
            value={type}
            onValueChange={(val) => setType(val as "dark" | "light")}
            align="left"
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </Select>
        </div>
      </div>

      <div className={styles.groups}>
        {TOKEN_GROUPS.map((group) => (
          <div key={group.id} className={styles.group}>
            <div className={styles.groupLabel}>{group.label}</div>
            {group.tokens.map((token) => {
              const v = draft[token];
              if (!v) return null;
              return (
                <div key={token} className={styles.tokenRow}>
                  <span className={styles.tokenName}>{token.replace("--wb-", "")}</span>
                  <div className={styles.sliders}>
                    <Slider
                      label="L"
                      value={v.l}
                      min={0}
                      max={1}
                      step={0.005}
                      onChange={(l) => updateToken(token, { ...v, l })}
                    />
                    <Slider
                      label="C"
                      value={v.c}
                      min={0}
                      max={0.4}
                      step={0.005}
                      onChange={(c) => updateToken(token, { ...v, c })}
                    />
                    <Slider
                      label="H"
                      value={v.h}
                      min={0}
                      max={360}
                      step={1}
                      onChange={(h) => updateToken(token, { ...v, h })}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange(v: number): void;
}) {
  return (
    <label className={styles.slider}>
      <span className={styles.sliderLabel}>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
      />
      <span className={styles.sliderValue}>{value.toFixed(step < 1 ? 3 : 0)}</span>
    </label>
  );
}

function slug(s: string): string {
  return s
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "") || "theme";
}
