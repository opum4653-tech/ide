/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import React, { useState } from "react";
import { localize } from "@ninide/nls";
import { Markdown } from "@ninide/ui-markdown/components";
import { FileIcon } from "@/lib/files/fileIcons";
import {
  detectPreviewKind,
  previewKindLabel,
  codeLanguage,
} from "@ninide/platform/files/file-kind";
import type { ZipReader } from "@ninide/files-kb";
import {
  extractDocxFromZip,
  extractPptxFromZip,
  extractSheetFromZip,
  readZipFromBase64,
  makeDocZipReader,
} from "@ninide/files-kb/renderer";
import { PdfJsPreview } from "./PdfJsPreview";
import { DocxPreview } from "./DocxPreview";
import { XlsxPreview } from "./XlsxPreview";
import { PptxPreview } from "./PptxPreview";
import { pickOfficePreviewKind } from "../../controller/officePreview";
import { useSlotComponents } from "@ninide/ui-runtime/client";
import { UniverEditor } from "./UniverEditor";
import { docTextToDocumentData, sheetSourceToWorkbookData } from "../../controller/univerBridge";
import { MonacoCodePreview } from "./MonacoCodePreview";

function defaultDocExtractor(content: string): ZipReader | null {
  try {
    const files = readZipFromBase64(content);
    if (Object.keys(files).length === 0) return null;
    return makeDocZipReader(files);
  } catch {
    return null;
  }
}

interface FilePreviewProps {
   
  filename: string;
   
  content: string;
   
  onCopyText?: (text: string) => void;

  docExtractor?: (filename: string) => ZipReader | null;

  univerEditing?: boolean;

  richOfficePreview?: boolean;
}

export function FilePreview({
  filename,
  content,
  onCopyText,
  docExtractor,
  univerEditing,
  richOfficePreview = true,
}: FilePreviewProps) {

  const slotDocx = useSlotComponents("workbench.preview.docx");
  const slotXlsx = useSlotComponents("workbench.preview.xlsx");
  const slotPptx = useSlotComponents("workbench.preview.pptx");
  const slotOfficePreviews = React.useMemo(
    () => ({ docx: slotDocx, xlsx: slotXlsx, pptx: slotPptx }),
    [slotDocx, slotXlsx, slotPptx],
  );
  const kind = detectPreviewKind(filename);

  if (kind === "image") {
    return (
      <div className="file-preview file-preview--image">
        <div className="file-preview__head">
          <span className="file-preview__name">{filename}</span>
          <span className="file-preview__kind">{previewKindLabel(kind)}</span>
        </div>
        <img className="file-preview__img" src={content} alt={filename} />
      </div>
    );
  }

  if (kind === "markdown") {
    return (
      <div className="file-preview file-preview--markdown">
        <div className="file-preview__head">
          <span className="file-preview__name">{filename}</span>
          <span className="file-preview__kind">{previewKindLabel(kind)}</span>
        </div>
        <div className="file-preview__body">
          <Markdown complete>{content}</Markdown>
        </div>
      </div>
    );
  }

  if (kind === "code" || kind === "text") {
    return (
      <CodePreview
        filename={filename}
        content={content}
        kind={kind}
        onCopyText={onCopyText}
      />
    );
  }

  if (kind === "audio") {
    return (
      <div className="file-preview file-preview--audio">
        <div className="file-preview__head">
          <span className="file-preview__name">{filename}</span>
          <span className="file-preview__kind">{previewKindLabel(kind)}</span>
        </div>
        <div className="file-preview__media">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <audio className="file-preview__audio" src={content} controls>
            {localize("workbench.filePreview.audioUnsupported", "Your browser does not support audio preview.")}
          </audio>
        </div>
      </div>
    );
  }

  if (kind === "video") {
    return (
      <div className="file-preview file-preview--video">
        <div className="file-preview__head">
          <span className="file-preview__name">{filename}</span>
          <span className="file-preview__kind">{previewKindLabel(kind)}</span>
        </div>
        <div className="file-preview__media">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <video className="file-preview__video" src={content} controls>
            {localize("workbench.filePreview.videoUnsupported", "Your browser does not support video preview.")}
          </video>
        </div>
      </div>
    );
  }

  if (kind === "docx" || kind === "pptx" || kind === "sheet") {
    const zip = docExtractor?.(filename) ?? defaultDocExtractor(content);
    const extracted =
      zip && kind === "docx" ? extractDocxFromZip(zip)
      : zip && kind === "pptx" ? extractPptxFromZip(zip)
      : zip && kind === "sheet" ? extractSheetFromZip(zip)
      : null;
    const sheets =
      kind === "sheet" && extracted
        ? (extracted as { sheets: Array<{ name: string; rows: string[][] }> }).sheets
        : undefined;
     
    const readOnly = (
      <DocPreview
        filename={filename}
        kind={kind}
        text={extracted?.text ?? null}
        sheets={sheets}
        onCopyText={onCopyText}
      />
    );

    let univerNode: JSX.Element | null = null;
    if (univerEditing !== false && extracted) {
      if (kind === "sheet" && sheets && sheets.length > 0) {
        univerNode = (
          <UniverEditor
            filename={filename}
            kind="sheet"
            data={sheetSourceToWorkbookData(filename, { sheets })}
            fallback={readOnly}
          />
        );
      } else if (kind === "docx" && extracted.text) {
        univerNode = (
          <UniverEditor
            filename={filename}
            kind="docx"
            data={docTextToDocumentData(filename, extracted.text)}
            fallback={readOnly}
          />
        );
      }
    }
    if (univerNode) return univerNode;

    if (extracted) {
      return readOnly;
    }

    if (!docExtractor) {
      return readOnly;
    }

    if (richOfficePreview && content.length > 0) {

      const officeKind = pickOfficePreviewKind(filename);
      if (officeKind) {
         
        const slotImpls =
          officeKind === "docx" ? slotOfficePreviews.docx
          : officeKind === "xlsx" ? slotOfficePreviews.xlsx
          : slotOfficePreviews.pptx;
        const SlotImpl = slotImpls[0] as
          | React.ComponentType<{ filename: string; content: string; fallback: React.ReactNode; className?: string }>
          | undefined;
        const Builtin =
          officeKind === "docx" ? DocxPreview
          : officeKind === "xlsx" ? XlsxPreview
          : PptxPreview;
        const Impl = SlotImpl ?? Builtin;
        return <Impl filename={filename} content={content} fallback={readOnly} />;
      }
    }
    return readOnly;
  }

  if (kind === "pdf") {
    return (
      <PdfJsPreview
        filename={filename}
        content={content}
        fallback={
          <div className="file-preview file-preview--pdf">
            <div className="file-preview__head">
              <span className="file-preview__name">{filename}</span>
              <span className="file-preview__kind">{previewKindLabel(kind)}</span>
            </div>
            <iframe
              className="file-preview__pdf"
              src={content}
              title={filename}
            />
          </div>
        }
      />
    );
  }

  return (
    <div className="file-preview file-preview--binary">
      <div className="file-preview__head">
        <span className="file-preview__name">{filename}</span>
        <span className="file-preview__kind">{previewKindLabel(kind)}</span>
      </div>
      <div className="file-preview__placeholder">
        <FileIcon
          fileName={filename}
          className="file-preview__placeholder-icon"
        />
        <span className="file-preview__placeholder-text">
          {localize("workbench.filePreview.inlineUnsupported", "{0} does not support inline preview yet. Open with a local application.", previewKindLabel(kind))}
        </span>
      </div>
    </div>
  );
}

function CodePreview({
  filename,
  content,
  kind,
  onCopyText,
}: {
  filename: string;
  content: string;
  kind: "code" | "text";
  onCopyText?: (text: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const lang = kind === "code" ? codeLanguage(filename) : "text";
  const copy = () => {
    onCopyText?.(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className="file-preview file-preview--code">
      <div className="file-preview__head">
        <span className="file-preview__name">{filename}</span>
        <span className="file-preview__lang">{lang}</span>
        <button
          type="button"
          className="file-preview__copy"
          onClick={copy}
          aria-label={localize("workbench.filePreview.copyContentAria", "Copy content")}
        >
          {copied ? localize("workbench.filePreview.copied", "Copied") : localize("workbench.filePreview.copy", "Copy")}
        </button>
      </div>
      <MonacoCodePreview
        value={content}
        language={lang}
        filename={filename}
        className="file-preview__code"
        onCursorChange={(info) => {
          window.dispatchEvent(
            new CustomEvent("ninide:editor-telemetry", {
              detail: {
                activeFile: filename,
                cursorLine: info.cursorLine,
                selectionPreview: info.selectionPreview,
              },
            }),
          );
        }}
        onInlinePrompt={(promptText, selectionText, startLine, endLine) => {
          const formatted = `@${filename} (L${startLine}–L${endLine}): ${promptText}\n\`\`\`${lang}\n${selectionText}\n\`\`\``;
          window.dispatchEvent(
            new CustomEvent("ninide:insert-composer-text", {
              detail: { text: formatted, append: true },
            }),
          );
        }}
      />
    </div>
  );
}

function DocPreview({
  filename,
  kind,
  text,
  sheets,
  onCopyText,
}: {
  filename: string;
  kind: "docx" | "pptx" | "sheet";
  text: string | null;
  sheets?: Array<{ name: string; rows: string[][] }>;
  onCopyText?: (text: string) => void;
}) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    if (text) {
      onCopyText?.(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  };
  return (
    <div className={"file-preview file-preview--doc"}>
      <div className="file-preview__head">
        <span className="file-preview__name">{filename}</span>
        <span className="file-preview__kind">{previewKindLabel(kind)}</span>
        {text && (
          <button
            type="button"
            className="file-preview__copy"
            onClick={copy}
            aria-label={localize("workbench.filePreview.copyTextAria", "Copy text")}
          >
            {copied ? localize("workbench.filePreview.copied", "Copied") : localize("workbench.filePreview.copyText", "Copy Text")}
          </button>
        )}
      </div>
      {text == null ? (
        <div className="file-preview__placeholder">
          <FileIcon
            fileName={filename}
            className="file-preview__placeholder-icon"
          />
          <span className="file-preview__placeholder-text">
            {localize("workbench.filePreview.docExtractorMissing", "{0} preview requires a document extractor (docExtractor). Open with a local application instead.", previewKindLabel(kind))}
          </span>
        </div>
      ) : kind === "sheet" && sheets && sheets.length > 0 ? (
        <div className="file-preview__doc-body">
          {sheets.map((s, si) => (
            <div key={si} className="file-preview__sheet">
              <div className="file-preview__sheet-name">{s.name}</div>
              <table className="file-preview__table">
                <tbody>
                  {s.rows.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, ci) => (
                        <td key={ci}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      ) : (
        <pre className="file-preview__doc-text">{text}</pre>
      )}
    </div>
  );
}
