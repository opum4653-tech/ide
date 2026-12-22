/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve } from "node:path";

export interface ExtensionContentScriptSummary {
  matches: string[];
  js: string[];
  css: string[];
  missing: string[];
}

export interface ExtensionManifestSummary {
  name?: string;
  version?: string;
  manifestVersion?: number;
  description?: string;
  permissions: string[];
  hostPermissions: string[];
  contentScripts: ExtensionContentScriptSummary[];
  popup?: string;
  optionsPage?: string;
  serviceWorker?: string;
  backgroundScripts: string[];
}

export interface ExtensionInspection {
  extensionPath: string;
  manifestPath: string;
  ok: boolean;
  manifest?: ExtensionManifestSummary;
  referencedFiles: string[];
  unreferencedFiles: string[];
  missingFiles: string[];
  warnings: string[];
  errors: string[];
}

const SKIP_DIRS = new Set(["node_modules", ".git", ".svn", "dist", "build", "__tests__", "test", "tests"]);
const REFERENCED_EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".css", ".html", ".json"]);

function normalizeRelative(base: string, filePath: string): string {
  return relative(base, filePath).replace(/\\/g, "/");
}

function isGlob(value: string): boolean {
  return /[*?]/u.test(value);
}

function stripLeadingSlash(value: string): string {
  return value.replace(/^\/+/u, "");
}

function collectManifestReferencedPaths(manifest: Record<string, any>): string[] {
  const refs = new Set<string>();
  const add = (value: unknown): void => {
    if (typeof value === "string" && value.trim() && !isGlob(value)) {
      refs.add(stripLeadingSlash(value.trim()));
    }
  };
  const addIconValue = (value: unknown): void => {
    if (typeof value === "string") add(value);
    else if (value && typeof value === "object") {
      for (const entry of Object.values(value as Record<string, unknown>)) add(entry);
    }
  };

  addIconValue(manifest.icons);
  for (const key of ["action", "browser_action", "page_action"]) {
    const block = manifest[key] as Record<string, unknown> | undefined;
    if (block && typeof block === "object") {
      add(block.default_popup);
      addIconValue(block.default_icon);
    }
  }
  add(manifest.options_page);
  add(manifest.options_ui?.page);
  add(manifest.side_panel?.default_path);
  add(manifest.devtools_page);
  addIconValue(manifest.side_panel?.default_icon);
  if (manifest.chrome_url_overrides && typeof manifest.chrome_url_overrides === "object") {
    for (const value of Object.values(manifest.chrome_url_overrides as Record<string, unknown>)) add(value);
  }
  if (Array.isArray(manifest.content_scripts)) {
    for (const entry of manifest.content_scripts) {
      if (!entry || typeof entry !== "object") continue;
      for (const value of entry.js ?? []) add(value);
      for (const value of entry.css ?? []) add(value);
    }
  }
  const background = manifest.background as Record<string, unknown> | undefined;
  if (background && typeof background === "object") {
    add(background.service_worker);
    if (Array.isArray(background.scripts)) {
      for (const value of background.scripts) add(value);
    }
  }
  if (Array.isArray(manifest.declarative_net_request?.rule_resources)) {
    for (const rule of manifest.declarative_net_request.rule_resources) add(rule?.path);
  }
  if (Array.isArray(manifest.web_accessible_resources)) {
    for (const entry of manifest.web_accessible_resources) {
      if (typeof entry === "string") add(entry);
      else if (entry && typeof entry === "object" && Array.isArray(entry.resources)) {
        for (const value of entry.resources) add(value);
      }
    }
  }
  return [...refs];
}

function isRefWithinExtensionRoot(rel: string): boolean {
  return rel !== ".." && !rel.startsWith("../") && !rel.startsWith("..\\") && !isAbsolute(rel);
}

function collectHtmlReferences(extensionPath: string, htmlFiles: string[]): { refs: string[]; warnings: string[] } {
  const refs = new Set<string>();
  const warnings: string[] = [];
  const pattern = /(?:src|href)\s*=\s*["']([^"']+)["']/giu;
  for (const rel of htmlFiles) {
    let html: string;
    try {
      html = readFileSync(join(extensionPath, rel), "utf8");
    } catch {
      continue;
    }
    const htmlDir = dirname(rel);
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(html)) !== null) {
      const raw = (match[1] ?? "").trim();
      if (!raw || /^(https?:|data:|chrome:|chrome-extension:|\/\/|mailto:|tel:|javascript:|blob:|#)/iu.test(raw)) continue;
      // Chrome resolves popup/page references relative to the HTML file itself (so ../assets is valid).
      // A leading "/" means the extension root; strip query/hash fragments.
      const target = (raw.split(/[?#]/u)[0] ?? "").trim();
      if (!target || /[{}]|\$\{/u.test(target) || isGlob(target)) continue;
      const normalizedTarget = target.replace(/\\/g, "/");
      const candidate = normalizedTarget.startsWith("/")
        ? resolve(extensionPath, stripLeadingSlash(normalizedTarget))
        : resolve(extensionPath, htmlDir, normalizedTarget);
      const relRef = normalizeRelative(extensionPath, candidate);
      if (!isRefWithinExtensionRoot(relRef)) {
        warnings.push(`HTML page ${rel} references a path outside the extension root: ${raw}`);
        continue;
      }
      refs.add(relRef);
    }
  }
  return { refs: [...refs], warnings };
}

function collectScriptReferences(extensionPath: string, scriptFiles: string[]): string[] {
  const refs = new Set<string>();
  const pattern = /(?:import\s+(?:[^'"]*?\s+from\s+)?|importScripts\s*\(\s*|require\s*\(\s*)["']([^"']+)["']/giu;
  for (const rel of scriptFiles) {
    let source: string;
    try {
      source = readFileSync(join(extensionPath, rel), "utf8");
    } catch {
      continue;
    }
    const scriptDir = dirname(rel);
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(source)) !== null) {
      const raw = (match[1] ?? "").trim();
      if (!raw || /^(https?:|data:|chrome:|chrome-extension:|node:|\/\/)/iu.test(raw)) continue;
      const target = (raw.split(/[?#]/u)[0] ?? "").trim();
      if (!target) continue;
      const candidate = target.startsWith("/")
        ? resolve(extensionPath, stripLeadingSlash(target))
        : resolve(extensionPath, scriptDir, target);
      const relRef = normalizeRelative(extensionPath, candidate);
      if (isRefWithinExtensionRoot(relRef)) refs.add(relRef);
    }
  }
  return [...refs];
}

function walkExtensionFiles(extensionPath: string, dir = extensionPath, acc: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return acc;
  }
  for (const entry of entries) {
    if (entry.startsWith(".")) continue;
    const full = join(dir, entry);
    let stat;
    try {
      stat = statSync(full);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      if (SKIP_DIRS.has(entry)) continue;
      walkExtensionFiles(extensionPath, full, acc);
    } else if (stat.isFile()) {
      acc.push(normalizeRelative(extensionPath, full));
    }
  }
  return acc;
}

/**
 * Static pre-flight inspection of an unpacked Chrome extension folder and its manifest.json.
 * Mirrors the manual chrome://extensions checks (missing referenced files, unused scripts not in manifest).
 */
export function inspectExtension(extensionPath: string): ExtensionInspection {
  const absolute = resolve(extensionPath);
  const manifestPath = join(absolute, "manifest.json");
  const referenced = new Set<string>();
  const missingFiles: string[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];

  if (!existsSync(absolute) || !statSync(absolute).isDirectory()) {
    errors.push(`Extension folder does not exist: ${absolute}`);
    return { extensionPath: absolute, manifestPath, ok: false, referencedFiles: [], unreferencedFiles: [], missingFiles, warnings, errors };
  }
  if (!existsSync(manifestPath)) {
    errors.push(`manifest.json is missing in ${absolute}`);
    return { extensionPath: absolute, manifestPath, ok: false, referencedFiles: [], unreferencedFiles: [], missingFiles, warnings, errors };
  }

  let rawManifest: Record<string, any>;
  try {
    rawManifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, any>;
  } catch (error) {
    errors.push(`manifest.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    return { extensionPath: absolute, manifestPath, ok: false, referencedFiles: [], unreferencedFiles: [], missingFiles, warnings, errors };
  }
  if (!rawManifest || typeof rawManifest !== "object" || Array.isArray(rawManifest)) {
    errors.push("manifest.json must contain a JSON object");
    return { extensionPath: absolute, manifestPath, ok: false, referencedFiles: [], unreferencedFiles: [], missingFiles, warnings, errors };
  }

  for (const ref of collectManifestReferencedPaths(rawManifest)) {
    const relRef = normalizeRelative(absolute, resolve(absolute, stripLeadingSlash(ref)));
    if (!isRefWithinExtensionRoot(relRef)) {
      warnings.push(`manifest.json references a path outside the extension root: ${ref}`);
      continue;
    }
    referenced.add(relRef);
  }
  const allFiles = walkExtensionFiles(absolute);
  const htmlFiles = allFiles.filter((file) => extname(file).toLowerCase() === ".html");
  for (const htmlRel of htmlFiles) referenced.add(htmlRel);
  const htmlScan = collectHtmlReferences(absolute, htmlFiles);
  for (const ref of htmlScan.refs) referenced.add(ref);
  warnings.push(...htmlScan.warnings);
  const scriptFiles = allFiles.filter((file) => /\.[cm]?js$/iu.test(file));
  for (const ref of collectScriptReferences(absolute, scriptFiles)) referenced.add(ref);

  for (const ref of referenced) {
    if (ref === "manifest.json") continue;
    if (!existsSync(join(absolute, ref))) missingFiles.push(ref);
  }

  const contentScripts: ExtensionContentScriptSummary[] = [];
  if (Array.isArray(rawManifest.content_scripts)) {
    for (const entry of rawManifest.content_scripts) {
      if (!entry || typeof entry !== "object") continue;
      const js = Array.isArray(entry.js) ? entry.js.map(String) : [];
      const css = Array.isArray(entry.css) ? entry.css.map(String) : [];
      const matches = Array.isArray(entry.matches) ? entry.matches.map(String) : [];
      const missing = [...js, ...css].filter((file) => !existsSync(join(absolute, stripLeadingSlash(file))));
      if (matches.length === 0) warnings.push("A content_scripts entry has no matches pattern, so it will never inject.");
      contentScripts.push({ matches, js, css, missing });
    }
  }
  if (contentScripts.length === 0) {
    warnings.push("No content_scripts are declared in manifest.json; page-injection scripts may never run.");
  }

  const unreferencedFiles = allFiles.filter((file) => {
    if (file === "manifest.json") return false;
    if (!REFERENCED_EXTENSIONS.has(extname(file).toLowerCase())) return false;
    if (referenced.has(file)) return false;
    return ![...referenced].some((ref) => file === ref || file.startsWith(`${ref}/`));
  });
  for (const unused of unreferencedFiles.filter((file) => /\.[cm]?js$/iu.test(file)).slice(0, 25)) {
    warnings.push(`${unused} exists in the extension folder but is not referenced by manifest.json or any HTML page.`);
  }
  if (missingFiles.length > 0) {
    errors.push(`Missing files referenced by manifest.json/HTML: ${missingFiles.join(", ")}`);
  }

  const action = (rawManifest.action ?? rawManifest.browser_action) as Record<string, unknown> | undefined;
  const background = rawManifest.background as Record<string, unknown> | undefined;

  return {
    extensionPath: absolute,
    manifestPath,
    ok: errors.length === 0,
    manifest: {
      name: typeof rawManifest.name === "string" ? rawManifest.name : undefined,
      version: typeof rawManifest.version === "string" ? rawManifest.version : undefined,
      manifestVersion: typeof rawManifest.manifest_version === "number" ? rawManifest.manifest_version : undefined,
      description: typeof rawManifest.description === "string" ? rawManifest.description : undefined,
      permissions: Array.isArray(rawManifest.permissions) ? rawManifest.permissions.map(String) : [],
      hostPermissions: Array.isArray(rawManifest.host_permissions) ? rawManifest.host_permissions.map(String) : [],
      contentScripts,
      ...(typeof action?.default_popup === "string" ? { popup: action.default_popup } : {}),
      ...(typeof rawManifest.options_page === "string"
        ? { optionsPage: rawManifest.options_page }
        : typeof (rawManifest.options_ui as Record<string, unknown> | undefined)?.page === "string"
          ? { optionsPage: String((rawManifest.options_ui as Record<string, unknown>).page) }
          : {}),
      ...(typeof background?.service_worker === "string" ? { serviceWorker: background.service_worker } : {}),
      backgroundScripts: Array.isArray(background?.scripts) ? background.scripts.map(String) : [],
    },
    referencedFiles: [...referenced].sort(),
    unreferencedFiles,
    missingFiles,
    warnings,
    errors,
  };
}
