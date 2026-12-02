/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface ZipReader {
   
  readText(path: string): string | null;
   
  listEntries(): string[];
}

export interface DocxExtract {
   
  paragraphs: string[];
   
  text: string;
}

function extractTextNodes(xml: string, tagName: "w:t" | "a:t"): string[] {
  const out: string[] = [];
   
  const paraTag = tagName === "w:t" ? "w:p" : "a:p";
  const paraRe = new RegExp(`<${paraTag}[ >]`, "g");
   
  const starts: number[] = [];
  let m: RegExpExecArray | null;
  while ((m = paraRe.exec(xml)) !== null) starts.push(m.index);
  starts.push(xml.length);
  for (let i = 0; i < starts.length - 1; i++) {
    const seg = xml.slice(starts[i], starts[i + 1]);
    const tRe = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, "g");
    let tm: RegExpExecArray | null;
    let para = "";
    while ((tm = tRe.exec(seg)) !== null) {
       
      para += decodeXml(tm[1]);
    }
    para = para.trim();
    if (para) out.push(para);
  }
  return out;
}

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

export function extractDocxParagraphs(documentXml: string): DocxExtract {
  const paragraphs = extractTextNodes(documentXml, "w:t");
  return { paragraphs, text: paragraphs.join("\n") };
}

export interface PptxExtract {
   
  slides: string[][];
   
  text: string;
}

export function extractPptxSlides(slideXmls: Array<{ name: string; xml: string }>): PptxExtract {
  const sorted = [...slideXmls].sort((a, b) => slideIndex(a.name) - slideIndex(b.name));
  const slides = sorted.map((s) => extractTextNodes(s.xml, "a:t"));
  return { slides, text: slides.map((lines) => lines.join("\n")).join("\n\n") };
}

export function slideIndex(name: string): number {
  const m = name.match(/slide(\d+)\.xml$/i);
  return m ? parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
}

export interface SheetExtract {
   
  sheets: Array<{ name: string; rows: string[][] }>;
   
  text: string;
}

export function extractSheets(
  sheetXmls: Array<{ name: string; xml: string }>,
  sharedStrings: string[] = [],
): SheetExtract {
  const sheets = sheetXmls.map(({ name, xml }) => {
    const rows: string[][] = [];
    const rowRe = /<row[^>]*>([\s\S]*?)<\/row>/g;
    let rm: RegExpExecArray | null;
    while ((rm = rowRe.exec(xml)) !== null) {
      const rowXml = rm[1];
      const cells: string[] = [];
      const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
      let cm: RegExpExecArray | null;
      while ((cm = cellRe.exec(rowXml)) !== null) {
        const attrs = cm[1];
        const inner = cm[2];
        const isShared = /t="s"/.test(attrs);
        const vMatch = inner.match(/<v>([\s\S]*?)<\/v>/);
        const isMatch = inner.match(/<is>([\s\S]*?)<\/is>/);
        let value = "";
        if (isMatch) {
           
          const tMatch = isMatch[1].match(/<t[^>]*>([\s\S]*?)<\/t>/g);
          value = tMatch ? tMatch.map((t) => t.replace(/<[^>]+>/g, "")).join("") : "";
        } else if (vMatch) {
          value = decodeXml(vMatch[1]);
          if (isShared) {
            const idx = parseInt(value, 10);
            value = Number.isFinite(idx) && idx < sharedStrings.length ? sharedStrings[idx] : value;
          }
        }
        cells.push(decodeXml(value));
      }
      if (cells.length) rows.push(cells);
    }
    return { name, rows };
  });
  const text = sheets
    .map((s) => `# ${s.name}\n` + s.rows.map((r) => r.join("\t")).join("\n"))
    .join("\n\n");
  return { sheets, text };
}

export function extractSharedStrings(sharedStringsXml: string): string[] {
  const out: string[] = [];
  const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  let m: RegExpExecArray | null;
  while ((m = siRe.exec(sharedStringsXml)) !== null) {
    const tRe = /<t[^>]*>([\s\S]*?)<\/t>/g;
    let tm: RegExpExecArray | null;
    let val = "";
    while ((tm = tRe.exec(m[1])!) !== null) {
      val += decodeXml(tm[1]);
    }
    out.push(val);
  }
  return out;
}

export function extractDocxFromZip(zip: ZipReader): DocxExtract | null {
  const xml = zip.readText("word/document.xml");
  if (xml == null) return null;
  return extractDocxParagraphs(xml);
}

export function extractPptxFromZip(zip: ZipReader): PptxExtract | null {
  const names = zip.listEntries().filter((n) => /ppt\/slides\/slide\d+\.xml$/i.test(n));
  if (names.length === 0) return null;
  const slideXmls = names
    .map((name) => ({ name, xml: zip.readText(name) ?? "" }))
    .filter((s) => s.xml);
  if (slideXmls.length === 0) return null;
  return extractPptxSlides(slideXmls);
}

export function extractSheetFromZip(zip: ZipReader): SheetExtract | null {
  const ssXml = zip.readText("xl/sharedStrings.xml");
  const shared = ssXml ? extractSharedStrings(ssXml) : [];
  const names = zip
    .listEntries()
    .filter((n) => /xl\/worksheets\/sheet\d+\.xml$/i.test(n));
  if (names.length === 0) return null;
  const sheetXmls = names.map((name) => ({ name: sheetNameFromPath(name), xml: zip.readText(name) ?? "" }));
  return extractSheets(sheetXmls, shared);
}

export function sheetNameFromPath(path: string): string {
  const m = path.match(/sheet(\d+)\.xml$/i);
  return m ? `Sheet${m[1]}` : path;
}
