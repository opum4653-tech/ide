/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { NinsorAgentPromptContentPart, AgentHostState } from "./core/stateShape";
import { extractPdfTextByPage } from "../../../../code/electronMain/host/context/documents/pdfTextExtractor";
import { extractDocxTextByParagraph } from "../../../../code/electronMain/host/context/documents/docxTextExtractor";
import { DEFAULT_TRUNCATION_OPTIONS, truncateDocumentBlocks } from "../../../../code/electronMain/host/context/documents/documentTruncator";

const TEXT_DOC_MIME = /^(text\/(plain|markdown|csv|html|xml)|application\/(json|xml|yaml))$/i;
const DOCX_MIME = /^application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document$/i;

export async function extractDocumentPromptBlocks(
  content: readonly NinsorAgentPromptContentPart[],
): Promise<{
  blocks: string[];
  truncated: boolean;
  dropped: number;
  totalChars: number;
}> {
  const docBlocks: string[] = [];
  for (const part of content) {
    if (part.type !== "file") continue;
    const label = part.name || "document";
    if (part.mediaType.toLowerCase() === "application/pdf") {
      try {
        const pages = await extractPdfTextByPage(new Uint8Array(Buffer.from(part.data, "base64")));
        pages.forEach((pageText, index) => {
          docBlocks.push(
            `\n\n<document name=${JSON.stringify(label)} mediaType=${JSON.stringify(part.mediaType)} page=${index + 1}>\n${pageText}\n</document>`,
          );
        });
      } catch {
        docBlocks.push(
          `\n\n<document-binary name=${JSON.stringify(label)} mediaType=${JSON.stringify(part.mediaType)}>\n(PDF text extraction failed; attachment kept in composer)\n</document-binary>`,
        );
      }
    } else if (DOCX_MIME.test(part.mediaType)) {
      try {
        const paragraphs = await extractDocxTextByParagraph(
          new Uint8Array(Buffer.from(part.data, "base64")),
        );
        if (paragraphs.length === 0) {
          docBlocks.push(
            `\n\n<document-binary name=${JSON.stringify(label)} mediaType=${JSON.stringify(part.mediaType)}>\n(docx has no extractable paragraphs; attachment kept in composer)\n</document-binary>`,
          );
        } else {
          paragraphs.forEach((paragraph) => {
            docBlocks.push(
              `\n\n<document name=${JSON.stringify(label)} mediaType=${JSON.stringify(part.mediaType)} paragraph=${paragraph.index + 1}>\n${paragraph.text}\n</document>`,
            );
          });
        }
      } catch {
        docBlocks.push(
          `\n\n<document-binary name=${JSON.stringify(label)} mediaType=${JSON.stringify(part.mediaType)}>\n(docx text extraction failed; attachment kept in composer)\n</document-binary>`,
        );
      }
    } else if (TEXT_DOC_MIME.test(part.mediaType)) {
      let decoded: string;
      try {
        decoded = Buffer.from(part.data, "base64").toString("utf8");
      } catch {
        decoded = "";
      }
      docBlocks.push(
        `\n\n<document name=${JSON.stringify(label)} mediaType=${JSON.stringify(part.mediaType)}>\n${decoded}\n</document>`,
      );
    } else {
      docBlocks.push(
        `\n\n<document-binary name=${JSON.stringify(label)} mediaType=${JSON.stringify(part.mediaType)} bytes=${(part.data.length / 4) * 3}>\n(base64 payload omitted in transcript; bytes=${part.data.length})\n</document-binary>`,
      );
    }
  }

  const truncation = truncateDocumentBlocks(docBlocks, DEFAULT_TRUNCATION_OPTIONS);
  return {
    blocks: truncation.blocks,
    truncated: truncation.truncated,
    dropped: truncation.dropped,
    totalChars: truncation.totalChars,
  };
}

export async function persistAndMapPublicContent(
  state: AgentHostState,
  sessionId: string,
  content: readonly NinsorAgentPromptContentPart[],
): Promise<{
  attachmentRefs: Array<{ attachmentId: string; mediaType: string; bytes: number; sha256: string; name?: string }>;
  publicContent: Array<Record<string, unknown>>;
}> {
  const attachmentRefs: Array<{
    attachmentId: string;
    mediaType: string;
    bytes: number;
    sha256: string;
    name?: string;
  }> = [];
  for (const part of content) {
    if (part.type !== "image") continue;
    const attachment = await state.attachmentStore.save({
      sessionId,
      mediaType: part.mediaType,
      data: part.data,
      name: part.name,
    });
    attachmentRefs.push(attachment);
  }
  let attachmentIndex = 0;
  const publicContent = content.map((part) => {
    if (part.type === "text") return part as unknown as Record<string, unknown>;
    if (part.type === "file") {
      return {
        type: "file",
        mediaType: part.mediaType,
        ...(part.name ? { name: part.name } : {}),
      };
    }
    const ref = attachmentRefs[attachmentIndex++];
    return {
      type: "image",
      mediaType: part.mediaType,
      ...(part.name ? { name: part.name } : {}),
      ...(ref ? { attachmentId: ref.attachmentId } : {}),
    };
  });
  return { attachmentRefs, publicContent };
}
