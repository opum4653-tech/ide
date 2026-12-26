/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export {
  ContextPinStore,
  createContextPinProcessor,
  computeContextBreakdown,
  readCanonicalWorkspacePins,
  type PinnedContextEntry,
  type ContextBreakdownReport,
} from "../brain/memory/contextPin";
export { buildAppCompactionSettings } from "../host/compactionSettings";
export {
  getNativeIndexer,
  resetNativeIndexerCacheForTesting,
  type NativeEdgeSummary,
  type NativeGitStatusSummary,
  type NativeIndexerAddon,
  type NativeParsedCodeResult,
  type NativeScrubSecretsResult,
  type NativeSymbolSummary,
  type NativeWalkOptions,
  type NativeWalkedFileEntry,
} from "./nativeIndexer";
