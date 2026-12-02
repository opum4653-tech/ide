/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import {
  capturePiProfileSnapshot as capturePiProfileSnapshotImpl,
  restorePiProfileSnapshot as restorePiProfileSnapshotImpl,
} from "../profile/snapshot";
import type { PiProfileSnapshot } from "../profile/snapshot";

export type { PiProfileSnapshot };

export function buildSnapshotFacade() {
  return {
    capturePiProfileSnapshot: (...args: Parameters<typeof capturePiProfileSnapshotImpl>) =>
      capturePiProfileSnapshotImpl(...args),
    restorePiProfileSnapshot: (...args: Parameters<typeof restorePiProfileSnapshotImpl>) =>
      restorePiProfileSnapshotImpl(...args),
  };
}
