#!/usr/bin/env node
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";

const [, , srcDir, outDir, indexOutPath] = process.argv;
if (!srcDir || !outDir) {
  console.error("usage: convert-icons.ts <srcDir> <outDir> [indexOutPath]");
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

function analyze(text, fileName) {
  const exportName = fileName.replace(/\.tsx$/, "");
  const isLucide = /init_lucide_react\b|lucide_react/.test(text);
  const hasRealJsx = /=>\s*<svg[\s>]/.test(text);
  const hasJsxCall = /forwardRef\)\(\s*\(props,\s*ref\)\s*=>\s*\(0,\s*import_jsx_runtime\$\d+/.test(text) ||
                     /forwardRef\)\(\s*\(props,\s*ref\)\s*=>\s*\(?[0-9a-zA-Z_]*\s*,\s*import_jsx_runtime\$\d+/.test(text);
  const hasForwardRefJsxCall = /forwardRef\)\(\s*\(props,\s*ref\)\s*=>\s*[\s\S]*?jsx\)\s*\(\s*"svg"/.test(text);

  if (isLucide) {
    const m = text.match(/createIcon\(\s*([A-Z][A-Za-z0-9]+)\s*(?:,\s*(\{[\s\S]*?\}))?\s*\)/);
    if (m) {
       
      const customRe = new RegExp(`\\b${m[1]}\\s*=\\s*createLucideIcon\\(`);
      if (customRe.test(text)) {
        return { shape: "lucide-custom", exportName, ident: m[1], defaults: m[2] || "", text };
      }
      return { shape: "lucide-direct", exportName, ident: m[1], defaults: m[2] || "", text };
    }
  }

  if (hasRealJsx) {
     
    const m = text.match(/=>\s*(<svg[\s\S]*?<\/svg>)\s*\)/);
    if (m) return { shape: "real-jsx", exportName, svg: m[1], text };
  }

  if (hasForwardRefJsxCall || hasJsxCall) {
    const fwdMatch = text.match(
      /(\w+Raw)\s*=\s*(?:\(0,\s*import_react(?:\$\d+)?\.forwardRef\)|\(0,\s*import_react\$\d+\)\.forwardRef|\(\w+\)\.forwardRef|forwardRef)\s*\(\s*\(props,\s*ref\)\s*=>\s*([\s\S]*?)\)\)\s*;\s*\1\.displayName/
    );
    if (fwdMatch) {
      return { shape: "jsx-call", exportName, rawName: fwdMatch[1], body: fwdMatch[2].trim(), text };
    }
  }

  return { shape: "unknown", exportName, text };
}

function buildJsxCall(a) {
  const { exportName, body } = a;
  let s = body;
  s = s.replace(/\(0,\s*import_jsx_runtime\$\d+\.(jsx|jsxs)\)/g, "");
  s = s.replace(/\(0,\s*import_react\$\d+\)/g, "").trim();
  const m = s.match(/^\(?\s*"svg"\s*,\s*\{([\s\S]*)\}\s*\)?\s*$/);
  if (!m) return fail(exportName, "jsx-call svg attrs");
  let inner = m[1];

  const childIdx = findTopLevelKey(inner, "children:");
  let svgAttrs = inner;
  let childrenSrc = "";
  if (childIdx !== -1) {
    svgAttrs = inner.slice(0, childIdx).trim().replace(/,\s*$/, "");
    childrenSrc = inner.slice(childIdx + "children:".length).trim();
  }

  const attrLines = [];
  for (const part of splitTopLevel(svgAttrs, ",")) {
    const p = part.trim();
    if (!p || p === "ref") continue;
    if (p.startsWith("...")) {
       
      attrLines.push("{" + p + "}");
      continue;
    }
    const km = p.match(/^([\w-]+)\s*:\s*(.*)$/s);
    if (km) attrLines.push(propToJsx(km[1], km[2].trim()));
    else attrLines.push(p);
  }

  const childrenJsx = convertChildren(childrenSrc);
  const attrStr = attrLines.join("\n      ");
  const bodyJsx = childrenJsx ? `\n      ${childrenJsx}\n    ` : "";

  return `import { forwardRef } from "react";
import { createIcon } from "../Icon";

const ${exportName}Raw = forwardRef<SVGSVGElement>((props, ref) => (
  <svg
      ref={ref}
      ${attrStr}
    >${bodyJsx}</svg>
));
${exportName}Raw.displayName = "${exportName}Raw";

export const ${exportName} = createIcon(${exportName}Raw);
`;
}

function buildRealJsx(a) {
  const { exportName, svg } = a;
   
  const svgWithRef = svg.replace(/^<svg/, "<svg ref={ref}");
  return `import { forwardRef } from "react";
import { createIcon } from "../Icon";

const ${exportName}Raw = forwardRef<SVGSVGElement>((props, ref) => (
  ${svgWithRef}
));
${exportName}Raw.displayName = "${exportName}Raw";

export const ${exportName} = createIcon(${exportName}Raw);
`;
}

function buildLucideDirect(a) {
  const { exportName, ident, defaults } = a;
  const defaultsArg = defaults ? `, ${defaults}` : "";
  return `import { ${ident} } from "lucide-react";
import { createIcon } from "../Icon";

export const ${exportName} = createIcon(${ident}${defaultsArg});
`;
}

function buildLucideCustom(a) {
  const { exportName, ident, defaults, text } = a;
   
  const re = new RegExp(`${ident}\\s*=\\s*(createLucideIcon\\([\\s\\S]*?\\))\\s*;`);
  const m = text.match(re);
  if (!m) return fail(exportName, "lucide-custom extract");
  const call = m[1];
  const defaultsArg = defaults ? `, ${defaults}` : "";
  return `import { createLucideIcon } from "lucide-react";
import { createIcon } from "../Icon";

const ${ident} = ${call};
export const ${exportName} = createIcon(${ident}${defaultsArg});
`;
}

function buildStub(a, reason) {
  const { exportName } = a;
  return fail(exportName, reason);
}

function fail(exportName, reason) {
  return `// NINIDE-TODO(${reason}): icon not auto-converted; re-implement by hand.
export const ${exportName}: any = () => null;
`;
}

function propToJsx(key, value) {
  if (/^"[^"]*"$/.test(value)) return `${key}=${value}`;
  return `${key}={${value}}`;
}

function findTopLevelKey(s, key) {
  let depth = 0;
  for (let i = 0; i <= s.length - key.length; i++) {
    const c = s[i];
    if (c === "{" || c === "(" || c === "[") depth++;
    else if (c === "}" || c === ")" || c === "]") depth--;
    else if (depth === 0 && s.startsWith(key, i)) return i;
  }
  return -1;
}

function splitTopLevel(s, sep) {
  const out = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "{" || c === "(" || c === "[") depth++;
    else if (c === "}" || c === ")" || c === "]") depth--;
    if (c === sep && depth === 0) { out.push(cur); cur = ""; }
    else cur += c;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

function convertChildren(src) {
  if (!src) return "";
  src = src.trim().replace(/,\s*$/, "").trim();
  if (src.startsWith("(") && src.endsWith(")")) src = src.slice(1, -1).trim();

  if (src.startsWith("[")) {
    const out = [];
     
    const unitRe = /\(\s*"(\w+)"\s*,\s*(\{)/g;
    let lastEnd = 1;  
    let m;
    while ((m = unitRe.exec(src)) !== null) {
      const tag = m[1];
      const objStart = m.index + m[0].length - 1;  
      const objEnd = matchBrace(src, objStart, "{", "}");
      if (objEnd === -1) break;
      const objSrc = src.slice(objStart, objEnd + 1);
      out.push(element(tag, objSrc));
      lastEnd = objEnd + 1;
    }
    if (out.length) return out.join("\n      ");
  }

  const m = src.match(/^"(\w+)"\s*,\s*(\{[\s\S]*\})$/);
  if (m) return element(m[1], m[2]);
  return `{${src}}`;
}

function matchBrace(s, openIdx, open, close) {
  let depth = 0;
  for (let i = openIdx; i < s.length; i++) {
    const c = s[i];
    if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function element(tag, attrsSrc) {
  const inner = attrsSrc.slice(1, attrsSrc.lastIndexOf("}"));
  const lines = [];
  for (const part of splitTopLevel(inner, ",")) {
    const p = part.trim();
    if (!p) continue;
    const km = p.match(/^([\w-]+)\s*:\s*(.*)$/s);
    if (km) lines.push(propToJsx(km[1], km[2].trim()));
    else lines.push(p);
  }
  return `<${tag} ${lines.join(" ")} />`;
}

const files = readdirSync(srcDir).filter((f) => f.endsWith(".tsx") && f !== "index.tsx");
const counts = { "jsx-call": 0, "real-jsx": 0, "lucide-direct": 0, "lucide-custom": 0, stub: 0, unknown: 0 };
const exports = [];
const unknownFiles = [];

for (const f of files) {
  const text = readFileSync(join(srcDir, f), "utf8");
  const a = analyze(text, f);
  let src;
  switch (a.shape) {
    case "jsx-call": src = buildJsxCall(a); counts["jsx-call"]++; break;
    case "real-jsx": src = buildRealJsx(a); counts["real-jsx"]++; break;
    case "lucide-direct": src = buildLucideDirect(a); counts["lucide-direct"]++; break;
    case "lucide-custom": src = buildLucideCustom(a); counts["lucide-custom"]++; break;
    default: src = buildStub(a, `shape:${a.shape}`); counts.stub++; unknownFiles.push(f);
  }
   
  if (!/NINIDE-TODO/.test(src)) exports.push(a.exportName);
  writeFileSync(join(outDir, f.replace(/\.tsx$/, ".tsx")), src);
}

if (indexOutPath) {
  mkdirSync(dirname(indexOutPath), { recursive: true });
  const lines = exports.map((n) => `export { ${n} } from "./${n}";`);
  writeFileSync(indexOutPath, lines.join("\n") + "\n");
}

console.log("counts:", counts);
console.log("exports:", exports.length, "/", files.length);
if (unknownFiles.length) console.log("unconverted:", unknownFiles.join(", "));
