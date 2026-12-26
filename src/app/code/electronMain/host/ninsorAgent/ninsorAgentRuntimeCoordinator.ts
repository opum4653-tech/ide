/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createGenerationGate, type GenerationGate } from "@app/pluginHost";

export interface NinsorAgentSessionLike {
  waitForIdle(): Promise<void>;
  reload(): Promise<void>;
}

export interface NinsorAgentResourceLoaderLike {
  reload(): Promise<void>;
}

export interface NinsorAgentRuntimeCoordinatorOptions {
  getSession: () => NinsorAgentSessionLike | null;
  getResourceLoader: () => NinsorAgentResourceLoaderLike | null;
   
  generationGate?: GenerationGate;
  onReload?: (generation: number, reason?: string) => void;
   
  onReloadError?: (error: unknown, reason?: string) => void;
}

export class NinsorAgentRuntimeCoordinator {
  private readonly generationGate: GenerationGate;
  private tail: Promise<void> = Promise.resolve();

  constructor(private readonly options: NinsorAgentRuntimeCoordinatorOptions) {
    this.generationGate = options.generationGate ?? createGenerationGate();
  }

  get generation(): number { return this.generationGate.current(); }

  captureGeneration(): { generation: number; isCurrent: () => boolean } {
    return this.generationGate.capture();
  }

  reload(reason: string): Promise<void> {
    return this.enqueue(() => this.reloadCurrent(reason), reason);
  }

  reloadUntilStable(readRevision: () => number, reason: string): Promise<void> {
    return this.enqueue(async () => {
      let observedRevision = -1;
      while (observedRevision !== readRevision()) {
        observedRevision = readRevision();
        await this.reloadCurrent(reason);
        if (!this.options.getSession() && !this.options.getResourceLoader()) break;
      }
    });
  }

  private enqueue(operation: () => Promise<void>, reason?: string): Promise<void> {
    const run = this.tail.then(operation, operation);
    const observed = run.catch((error) => {
      this.options.onReloadError?.(error, reason);
      throw error;
    });
    this.tail = observed.then(() => undefined, () => undefined);
    return observed;
  }

  private async reloadCurrent(_reason: string): Promise<void> {
    const session = this.options.getSession();
    if (session) {
      await session.waitForIdle();
      if (this.options.getSession() !== session) return;
      await session.reload();
      const generation = this.generationGate.advance();
      this.options.onReload?.(generation, _reason);
      return;
    }
    const loader = this.options.getResourceLoader();
    if (loader) {
      await loader.reload();
      const generation = this.generationGate.advance();
      this.options.onReload?.(generation, _reason);
    }
  }
}
