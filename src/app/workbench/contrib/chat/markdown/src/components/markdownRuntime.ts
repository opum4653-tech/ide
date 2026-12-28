/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";
import remarkAlert from "remark-github-blockquote-alert";
import remarkMath from "remark-math";
import rehypeRaw from "rehype-raw";
import rehypeSlug from "rehype-slug";
import rehypeHighlight from "rehype-highlight";
import rehypeKatex from "rehype-katex";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { common } from "lowlight";
import { LinkifyIt } from "linkify-it";
import "katex/dist/katex.min.css";
import type { MarkdownConfig } from "../controller/types";

type SanitizeSchemaProperty =
  | string
  | readonly string[]
  | readonly [string, ...(string | number | boolean | RegExp | null | undefined)[]];

export type SanitizeSchema = {
  tagNames?: readonly string[] | null;
  attributes?: Record<string, readonly SanitizeSchemaProperty[] | null> | null;
  protocols?: Record<string, readonly string[] | null | undefined> | null;
  clobber?: readonly string[] | null;
  clobberPrefix?: string | null;
  strip?: readonly string[] | null;
  ancestors?: Record<string, readonly string[]> | null;
  allowComments?: boolean | null;
  allowDoctypes?: boolean | null;
  default?: SanitizeSchema | null;
};

export type MarkdownRuntime = {
  ReactMarkdown: typeof ReactMarkdown;
  remarkGfm: unknown;
  remarkBreaks: unknown;
  remarkAlert: unknown;
  remarkMath: unknown;
  rehypeRaw: unknown;
  rehypeSlug: unknown;
  rehypeHighlight: unknown;
  rehypeKatex: unknown;
  rehypeSanitize: unknown;
  defaultSchema: SanitizeSchema;
  common: Record<string, unknown>;
  LinkifyIt: typeof LinkifyIt;
};

const MATHML_TAG_NAMES = [
  "math",
  "semantics",
  "mrow",
  "msup",
  "mi",
  "mn",
  "mo",
  "mfrac",
  "msqrt",
  "mroot",
  "msubsup",
  "msub",
  "munder",
  "mover",
  "munderover",
  "mtable",
  "mtr",
  "mtd",
  "mspace",
  "mtext",
  "mstyle",
  "mpadded",
  "mphantom",
  "annotation",
  "maligngroup",
  "malignmark",
  "menclose",
  "merror",
  "mfenced",
  "mglyph",
  "mlabeledtr",
  "mlongdiv",
  "mmultiscripts",
  "mstack",
  "mscarries",
  "mscarry",
  "msgroup",
  "msline",
  "msrow",
  "maction",
] as const;

/**
 * Builds the `rehype-sanitize` schema preserving GitHub GFM attributes, alert icons, MathML, and KaTeX styling.
 */
export function buildSanitizeSchema(
  baseSchema: SanitizeSchema,
  config?: MarkdownConfig,
): SanitizeSchema {
  const schema: SanitizeSchema = { ...baseSchema };
  schema.attributes = {
    ...baseSchema.attributes,
    code: [...(baseSchema.attributes?.code || []), "className", "meta"],
    span: [...(baseSchema.attributes?.span || []), "className", "style", "ariaHidden", "role"],
    div: [...(baseSchema.attributes?.div || []), "className", "style", "dir"],
    p: [...(baseSchema.attributes?.p || []), "className", "dir"],
    pre: [...(baseSchema.attributes?.pre || []), "className"],
    svg: ["className", "viewBox", "width", "height", "ariaHidden", "fill"],
    path: ["d", "fill", "fillRule"],
    "agent-embed": ["src", "title"],
    "*": [
      ...(baseSchema.attributes?.["*"] || []),
      "className",
      "style",
      "ariaHidden",
      "role",
      "tabIndex",
      "id",
      "title",
    ],
    math: ["xmlns", "display", "alttext"],
    semantics: ["*"],
    annotation: ["encoding"],
    mrow: ["*"],
    msup: ["*"],
    msub: ["*"],
    msubsup: ["*"],
    mi: ["mathvariant"],
    mn: ["*"],
    mo: ["stretchy", "fence", "separator", "lspace", "rspace", "form"],
    mfrac: ["linethickness"],
    msqrt: ["*"],
    mroot: ["*"],
    munder: ["*"],
    mover: ["*"],
    munderover: ["*"],
    mtable: ["*"],
    mtr: ["*"],
    mtd: ["*"],
    mspace: ["width", "height", "depth"],
    mtext: ["*"],
    mstyle: ["*"],
    mpadded: ["*"],
    mphantom: ["*"],
  };
  schema.tagNames = [
    ...(baseSchema.tagNames || []),
    "mark",
    "svg",
    "path",
    "agent-embed",
    ...MATHML_TAG_NAMES,
  ];

  const extraSchemes = config?.customUrlSchemes?.map((s) => s.scheme) ?? [];
  schema.protocols = {
    ...baseSchema.protocols,
    href: [...(baseSchema.protocols?.href || []), ...extraSchemes],
  };
  if (config?.imageUrlResolver || config?.imageUrlResolverAsync || config?.resolveArtifactHtml) {
    schema.protocols = {
      ...schema.protocols,
      src: [
        ...(baseSchema.protocols?.src || []),
        "file",
        "local-file",
        "blob",
      ],
    };
  }
  return schema;
}

/**
 * Synchronous single-bundle Markdown runtime preventing any initial raw `<pre>` source flash.
 */
export const MARKDOWN_RUNTIME: MarkdownRuntime = {
  ReactMarkdown,
  remarkGfm,
  remarkBreaks,
  remarkAlert,
  remarkMath,
  rehypeRaw,
  rehypeSlug,
  rehypeHighlight,
  rehypeKatex,
  rehypeSanitize,
  defaultSchema: defaultSchema as SanitizeSchema,
  common,
  LinkifyIt,
};
