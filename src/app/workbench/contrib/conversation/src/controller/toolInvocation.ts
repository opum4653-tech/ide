/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export {
  isTerminalToolKind,
  unwrapToolOutputText,
  extractCdPrefix,
  extractCommandString,
  normalizeTerminalInvocation,
  type ShellLanguage,
  type NormalizedTerminalInvocation,
} from "./terminalInvocation";

export type {
  ToolCardCategory,
  ToolLineRange,
  ToolCardPresentation,
  ActivityGroupPresentation,
  ActivityGroupPartLike,
  ActivityGroupTiming,
} from "./tool/types";

export {
  classifyToolCategory,
  extractLineRangeBounds,
  formatLineRangeToken,
  formatLineRangeSuffix,
  stripLineRangeSuffix,
} from "./tool/categories";

export {
  extractTargetFromRawInput,
  formatToolCardPresentation,
  formatToolGroupPresentation,
} from "./tool/card";

export {
  formatCompactElapsed,
  formatActivityGroupPresentation,
} from "./tool/group";
