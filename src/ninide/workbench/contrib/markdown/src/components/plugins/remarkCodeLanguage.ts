/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { visit } from "unist-util-visit";
import type { Root, Code } from "mdast";
import { LanguageUtil } from "../utils/languageUtil";

const LANGUAGE_ALIASES: Record<string, string> = {
  vue: "xml",
  svelte: "xml",
  tsx: "typescript",
  ts: "typescript",
  jsx: "javascript",
  js: "javascript",
  py: "python",
  rb: "ruby",
  rs: "rust",
  cs: "csharp",
  kt: "kotlin",
  sh: "bash",
  zsh: "bash",
  yml: "yaml",
  pl: "perl",
  golang: "go",
};

const KNOWN_LANGUAGES = new Set([
  "javascript",
  "js",
  "typescript",
  "ts",
  "jsx",
  "tsx",
  "html",
  "css",
  "scss",
  "sass",
  "less",
  "vue",
  "svelte",
  "python",
  "py",
  "java",
  "go",
  "golang",
  "rust",
  "rs",
  "c",
  "cpp",
  "cxx",
  "cc",
  "csharp",
  "cs",
  "php",
  "ruby",
  "rb",
  "perl",
  "pl",
  "lua",
  "swift",
  "kotlin",
  "kt",
  "scala",
  "groovy",
  "r",
  "matlab",
  "julia",
  "bash",
  "sh",
  "zsh",
  "powershell",
  "ps1",
  "cmd",
  "bat",
  "json",
  "yaml",
  "yml",
  "xml",
  "toml",
  "ini",
  "csv",
  "sql",
  "mysql",
  "postgresql",
  "pgsql",
  "plsql",
  "mongodb",
  "markdown",
  "md",
  "rst",
  "asciidoc",
  "tex",
  "latex",
  "dockerfile",
  "makefile",
  "cmake",
  "nginx",
  "apache",
  "graphql",
  "protobuf",
  "proto",
  "thrift",
  "diff",
  "patch",
  "git",
  "gitignore",
  "vim",
  "regex",
  "asm",
  "assembly",
  "objectivec",
  "objc",
  "objective-c",
  "elixir",
  "erlang",
  "haskell",
  "clojure",
  "lisp",
  "scheme",
  "dart",
  "flutter",
  "wasm",
  "webassembly",
  "properties",
  "env",
  "dotenv",
  "text",
  "plaintext",
  "txt",
  "mermaid",
]);

function getHighlightLanguage(lang: string): string {
  const lowerLang = lang.toLowerCase();
  return LANGUAGE_ALIASES[lowerLang] || lowerLang;
}

function isKnownLanguage(str: string): boolean {
  return KNOWN_LANGUAGES.has(str.toLowerCase());
}

export function remarkCodeLanguage() {
  return (root: Root) => {
    visit(root, "code", (node: Code) => {
      if (typeof node.lang !== "string" || !node.lang) return;

      const originalLang = node.lang;
      let inferredLanguage: string | null = null;
      let shouldSetMeta = false;

      const match3 = originalLang.match(/^([a-zA-Z][a-zA-Z0-9]*):(\d+):(\d+):(.+)$/);
      if (match3) {
        const metaLanguage = match3[1];
        const filePath = match3[4];
        inferredLanguage = getHighlightLanguage(
          isKnownLanguage(metaLanguage)
            ? metaLanguage.toLowerCase()
            : LanguageUtil.getLanguageByFilename(filePath),
        );
        shouldSetMeta = true;
      }

      if (!inferredLanguage) {
        const match2 = originalLang.match(/^([a-zA-Z][a-zA-Z0-9]*):(\d+)-(\d+):(.+)$/);
        if (match2) {
          const metaLanguage = match2[1];
          const filePath = match2[4];
          inferredLanguage = getHighlightLanguage(
            isKnownLanguage(metaLanguage)
              ? metaLanguage.toLowerCase()
              : LanguageUtil.getLanguageByFilename(filePath),
          );
          shouldSetMeta = true;
        }
      }

      if (!inferredLanguage) {
        const match1 = originalLang.match(/^(\d+):(\d+):(.+)$/);
        if (match1) {
          const filePath = match1[3];
          inferredLanguage = getHighlightLanguage(
            LanguageUtil.getLanguageByFilename(filePath),
          );
          shouldSetMeta = true;
        }
      }

      if (!inferredLanguage && originalLang.includes(":")) {
        const firstPart = originalLang.split(":")[0];
        if (firstPart && isKnownLanguage(firstPart)) {
          inferredLanguage = getHighlightLanguage(firstPart.toLowerCase());
          shouldSetMeta = true;
        }
      }

      if (inferredLanguage && shouldSetMeta) {
        node.lang = inferredLanguage;
        node.meta = originalLang;
         
        node.data = {
          ...(node.data || {}),
          meta: originalLang,
          hProperties: {
            ...((node.data as { hProperties?: Record<string, unknown> } | undefined)
              ?.hProperties || {}),
            meta: originalLang,
          },
        } as typeof node.data;
      }
    });
  };
}
