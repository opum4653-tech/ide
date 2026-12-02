/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

interface BridgeCellData {
  v: string;
}

interface BridgeCellMatrix {
  [row: number]: { [col: number]: BridgeCellData };
}

export interface BridgeWorkbookData {
  id: string;
  name: string;
  sheetOrder: string[];
  sheets: Record<
    string,
    {
      id: string;
      name: string;
      cellData: BridgeCellMatrix;
      rowCount: number;
      columnCount: number;
    }
  >;
}

export interface BridgeDocumentData {
  id: string;
  title: string;
  body: { dataStream: string; paragraphs: Array<{ startIndex: number }> };
  documentStyle: Record<string, never>;
}

export interface SheetSource {
  sheets: Array<{ name: string; rows: string[][] }>;
}

const MIN_ROWS = 20;
const MIN_COLS = 10;

export function sheetSourceToWorkbookData(
  filename: string,
  source: SheetSource,
): BridgeWorkbookData {
  const sheets: BridgeWorkbookData["sheets"] = {};
  const sheetOrder: string[] = [];

  source.sheets.forEach((sheet, index) => {
    const id = `sheet-${index + 1}`;
    const cellData: BridgeCellMatrix = {};
    let maxCols = 0;

    sheet.rows.forEach((row, r) => {
      if (row.length > maxCols) maxCols = row.length;
      row.forEach((cell, c) => {
        if (cell === "") return;
        (cellData[r] ??= {})[c] = { v: cell };
      });
    });

    sheets[id] = {
      id,
      name: sheet.name || `Sheet${index + 1}`,
      cellData,
      rowCount: Math.max(sheet.rows.length, MIN_ROWS),
      columnCount: Math.max(maxCols, MIN_COLS),
    };
    sheetOrder.push(id);
  });

  return { id: filename || "workbook", name: filename || "workbook", sheetOrder, sheets };
}

export function docTextToDocumentData(
  filename: string,
  text: string,
): BridgeDocumentData {
  const lines = text.split("\n");
  const paragraphs: Array<{ startIndex: number }> = [];
  let dataStream = "";

  for (const line of lines) {
    dataStream += line;
    paragraphs.push({ startIndex: dataStream.length });
    dataStream += "\r";
  }
   
  dataStream += "\n";

  return {
    id: filename || "document",
    title: filename || "document",
    body: { dataStream, paragraphs },
    documentStyle: {},
  };
}
