/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import path from "path-browserify";

const FILE_NAME_TO_LANG: Record<string, string> = {
  dockerfile: "dockerfile",
  makefile: "makefile",
  "cmakelists.txt": "cmake",
  ".gitignore": "gitignore",
  jenkinsfile: "groovy",
  "go.mod": "go",
  "go.sum": "go",
  procfile: "plaintext",
  readme: "markdown",
  changelog: "markdown",
  license: "plaintext",
};

const EXT_TO_LANG: Record<string, string> = {
  ts: "typescript",
  tsx: "typescript",
  js: "javascript",
  jsx: "javascript",
  json: "json",
  css: "css",
  scss: "scss",
  sass: "sass",
  less: "less",
  html: "html",
  xml: "xml",
  md: "markdown",
  py: "python",
  java: "java",
  go: "go",
  rs: "rust",
  c: "c",
  cpp: "cpp",
  cc: "cpp",
  cxx: "cpp",
  h: "c",
  hpp: "cpp",
  cs: "csharp",
  php: "php",
  rb: "ruby",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  yml: "yaml",
  yaml: "yaml",
  sql: "sql",
  swift: "swift",
  kt: "kotlin",
  r: "r",
  m: "objectivec",
  mm: "objectivec",
  pl: "perl",
  lua: "lua",
  vim: "vim",
  diff: "diff",
  patch: "diff",
  proto: "protobuf",
  graphql: "graphql",
  vue: "xml",
  svelte: "xml",
  gitignore: "gitignore",
  mod: "go",
  toml: "ini",
  ini: "ini",
  env: "bash",
};

const LANGUAGE_DISPLAY_NAMES: Record<string, string> = {
  "": "Plain text",
  code: "Plain text",
  text: "Plain text",
  txt: "Plain text",
  plaintext: "Plain text",
  "plain-text": "Plain text",
  sh: "Bash",
  pwsh: "PowerShell",
  ps1: "PowerShell",
  powershell: "PowerShell",
  cmd: "Batch",
  bat: "Batch",
  dos: "Batch",
  ts: "TypeScript",
  typescript: "TypeScript",
  tsx: "TSX",
  js: "JavaScript",
  javascript: "JavaScript",
  mjs: "JavaScript",
  cjs: "JavaScript",
  jsx: "JSX",
  json: "JSON",
  jsonc: "JSONC",
  json5: "JSON5",
  py: "Python",
  py3: "Python",
  rs: "Rust",
  golang: "Go",
  cpp: "C++",
  "c++": "C++",
  cc: "C++",
  cxx: "C++",
  hpp: "C++",
  cs: "C#",
  csharp: "C#",
  kt: "Kotlin",
  rb: "Ruby",
  pl: "Perl",
  objc: "Objective-C",
  objectivec: "Objective-C",
  html: "HTML",
  htm: "HTML",
  css: "CSS",
  scss: "SCSS",
  xml: "XML",
  svg: "SVG",
  md: "Markdown",
  mdx: "MDX",
  yml: "YAML",
  yaml: "YAML",
  toml: "TOML",
  ini: "INI",
  env: "Dotenv",
  sql: "SQL",
  mysql: "SQL",
  postgresql: "PostgreSQL",
  sqlite: "SQLite",
  graphql: "GraphQL",
  gql: "GraphQL",
  php: "PHP",
  http: "HTTP",
  csv: "CSV",
  latex: "LaTeX",
  tex: "LaTeX",
  asm: "Assembly",
  nasm: "Assembly",
  wasm: "WebAssembly",
};

const SHELL_LANGUAGES = new Set([
  "bash",
  "sh",
  "shell",
  "zsh",
  "fish",
  "powershell",
  "pwsh",
  "ps1",
  "cmd",
  "bat",
  "batch",
  "dos",
]);

export function isShellLanguage(language?: string): boolean {
  const key = (language || "").trim().toLowerCase();
  return SHELL_LANGUAGES.has(key);
}

export function formatLanguageDisplayName(language?: string): string {
  const raw = (language || "").trim();
  const key = raw.toLowerCase();
  if (key in LANGUAGE_DISPLAY_NAMES) {
    return LANGUAGE_DISPLAY_NAMES[key]!;
  }
  if (!raw) return "Plain text";
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export type LanguageIconSpec = {
  codiconClass: string;
  isShell: boolean;
};

export function resolveLanguageIconSpec(language?: string): LanguageIconSpec {
  const key = (language || "").trim().toLowerCase();
  if (!key || key === "code" || key === "text" || key === "txt" || key === "plaintext" || key === "plain-text") {
    return { codiconClass: "codicon-file-text", isShell: false };
  }
  if (key === "bash" || key === "sh" || key === "zsh" || key === "fish" || key === "shell") {
    return { codiconClass: "codicon-terminal-bash", isShell: true };
  }
  if (key === "powershell" || key === "pwsh" || key === "ps1") {
    return { codiconClass: "codicon-terminal-powershell", isShell: true };
  }
  if (key === "cmd" || key === "bat" || key === "batch" || key === "dos") {
    return { codiconClass: "codicon-terminal-cmd", isShell: true };
  }
  if (key === "diff" || key === "patch") {
    return { codiconClass: "codicon-diff", isShell: false };
  }
  if (key === "json" || key === "jsonc" || key === "json5") {
    return { codiconClass: "codicon-json", isShell: false };
  }
  if (key === "md" || key === "markdown" || key === "mdx") {
    return { codiconClass: "codicon-markdown", isShell: false };
  }
  if (key === "sql" || key === "mysql" || key === "postgres" || key === "postgresql" || key === "sqlite") {
    return { codiconClass: "codicon-database", isShell: false };
  }
  if (key === "regex" || key === "regexp") {
    return { codiconClass: "codicon-regex", isShell: false };
  }
  return { codiconClass: "codicon-file-code", isShell: false };
}

export const LanguageUtil = {
  getLanguageByFilename(filename = ""): string {
    if (!filename) return "plaintext";
    const base = path.basename(filename.replace(/\\/g, "/")) || filename;
    const lowerBasename = base.toLowerCase();
    if (FILE_NAME_TO_LANG[lowerBasename]) return FILE_NAME_TO_LANG[lowerBasename];
    const ext = path.extname(base).slice(1);
    if (ext) {
      const langByExt = EXT_TO_LANG[ext.toLowerCase()];
      if (langByExt) return langByExt;
    }
    return "plaintext";
  },
};
