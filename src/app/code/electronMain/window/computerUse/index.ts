/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export { createElectronComputerUseHostPort, dispatchComputerUseHostAction, disposeComputerUseHostEngine } from "./hostAdapter";
export { redactBitmapRegions } from "./captureService";
export { resolveScreenDipPoint, dipToPhysicalPoint, clampPointToDisplays } from "./dpiMapper";
export { ComputerUseInterruptMonitor } from "./interruptMonitor";
export { setComputerUseOverlayBootConfig } from "./overlayBoot";
export {
  dismissFloatingCompanion,
  getCompanionState,
  moveCompanionWindow,
  resizeCompanionWindow,
  syncFloatingCompanionTheme,
  triggerCompanionStop,
} from "./floatingMenuWindow";
export { getCursorOverlayState, syncCursorOverlayTheme } from "./cursorOverlay";
