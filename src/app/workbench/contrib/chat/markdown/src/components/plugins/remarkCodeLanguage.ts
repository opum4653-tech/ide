/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { visit } from "unist-util-visit";
import { common as lowlightCommon } from "lowlight";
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

const EXTRA_KNOWN_LANGUAGES = new Set([
  "html", "vue", "svelte", "toml", "jsx", "tsx", "mermaid", "dotenv", "env", "flutter", "objC", "text", "plaintext", "txt", "asm", "assembly",
]);

function getHighlightLanguage(lang: string): string {
  const lowerLang = lang.toLowerCase();
  return LANGUAGE_ALIASES[lowerLang] || lowerLang;
}

function isKnownLanguage(str: string): boolean {
  const key = str.toLowerCase();
  return key in lowlightCommon || key in LANGUAGE_ALIASES || EXTRA_KNOWN_LANGUAGES.has(key);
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
