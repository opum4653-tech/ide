/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface GenerationGate {
  readonly current: () => number;
  readonly advance: () => number;
  readonly isCurrent: (generation: number) => boolean;
  readonly capture: () => GenerationToken;
}

export interface GenerationToken {
  readonly generation: number;
  readonly isCurrent: () => boolean;
}

export function createGenerationGate(initialGeneration = 0): GenerationGate {
  if (!Number.isSafeInteger(initialGeneration) || initialGeneration < 0) {
    throw new RangeError("initial generation must be a non-negative safe integer");
  }
  let generation = initialGeneration;
  return {
    current: () => generation,
    advance: () => {
      if (generation === Number.MAX_SAFE_INTEGER) {
        throw new RangeError("generation exhausted");
      }
      generation += 1;
      return generation;
    },
    isCurrent: (candidate) => candidate === generation,
    capture: () => {
      const captured = generation;
      return { generation: captured, isCurrent: () => captured === generation };
    },
  };
}

export function applyIfCurrent<T>(
  gate: GenerationGate,
  token: GenerationToken,
  apply: () => T,
): T | undefined {
  return token.isCurrent() ? apply() : undefined;
}
