/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export type ToolCardCategory = "terminal" | "read" | "search" | "analyze" | "edit" | "task" | "tool";

export interface ToolLineRange {
  startLine: number;
  endLine?: number;
}

export interface ToolCardPresentation {
  category: ToolCardCategory;
  verb: string;
  target: string;
  officialIconKey?: string;
  targetPath?: string;
  displayFileName?: string;
  lineRangeSuffix?: string;
  startLine?: number;
  endLine?: number;
  isActive: boolean;
  isFailed: boolean;
  durationMs: number | null;
}

export interface ActivityGroupPresentation {
  isExplore: boolean;
  isAnalyze: boolean;
  isActive: boolean;
  verb: string;
  target: string;
  detailSummary: string;
  failedCount: number;
  showProgressRatio: boolean;
  finished: number;
  total: number;
  elapsedMs: number | null;
}

export interface ActivityGroupPartLike {
  kind: string;
  text?: string;
  complete?: boolean;
}

export interface ActivityGroupTiming {
  startedAt?: number;
  completedAt?: number;
}
