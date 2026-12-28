/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ComputerUseControlStrategy } from "../../../common/contracts/computerUse";

export interface ComputerUseCapabilityProfile {
  strategy: ComputerUseControlStrategy;
  supportsVision: boolean;
  includeScreenshot: boolean;
  includeUiTree: boolean;
  includeOcr: boolean;
  maxImagesInContext: number;
  maxSteps: number;
  reason: string;
}

export function detectComputerUseCapability(input: {
  modelId?: string;
  providerId?: string;
  modelInput?: readonly ("text" | "image")[] | readonly string[];
  contextWindow?: number;
  goal: string;
  preferBrowserDom?: boolean;
}): ComputerUseCapabilityProfile {
  const inputs = Array.isArray(input.modelInput) ? input.modelInput : [];
  const supportsVision = inputs.includes("image");
  const contextWindow = typeof input.contextWindow === "number" ? input.contextWindow : 128_000;
  const maxImagesInContext = contextWindow < 32_000 ? 1 : 2;
  const maxSteps = contextWindow < 32_000 ? 12 : 24;

  if (input.preferBrowserDom) {
    return {
      strategy: "browser_only",
      supportsVision,
      includeScreenshot: supportsVision,
      includeUiTree: false,
      includeOcr: false,
      maxImagesInContext,
      maxSteps,
      reason: "Goal targets browser DOM workflow (`externalBrowser` preferred over raw desktop clicks).",
    };
  }

  if (supportsVision) {
    return {
      strategy: "hybrid_vision",
      supportsVision: true,
      includeScreenshot: true,
      includeUiTree: true,
      includeOcr: false,
      maxImagesInContext,
      maxSteps,
      reason: `Active model (${input.providerId ?? "provider"}/${input.modelId ?? "model"}) declares image input; using UIA tree + resized screenshot + OCR on demand.`,
    };
  }

  return {
    strategy: "uia_ocr",
    supportsVision: false,
    includeScreenshot: false,
    includeUiTree: true,
    includeOcr: true,
    maxImagesInContext: 0,
    maxSteps,
    reason: `Active model (${input.providerId ?? "provider"}/${input.modelId ?? "model"}) is text-only; using Windows UIA control tree + WinRT OCR fallback without attaching images.`,
  };
}
