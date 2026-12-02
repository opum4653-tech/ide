/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createNeedsReviewGate, type NeedsReviewGate } from "./needsReviewGate";

let gate: NeedsReviewGate = createNeedsReviewGate();

export function installNeedsReviewGate(instance: NeedsReviewGate = createNeedsReviewGate()): void {
  gate = instance;
}

export function getNeedsReviewGate(): NeedsReviewGate {
  return gate;
}

export function __resetNeedsReviewGateForTest(): void {
  gate = createNeedsReviewGate();
}
