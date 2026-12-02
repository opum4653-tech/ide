/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

type RendererEventEmitter = (channel: string, payload: unknown) => void;

let rendererEventEmitter: RendererEventEmitter | null = null;

export function bindRendererEventEmitter(emitter: RendererEventEmitter): () => void {
  rendererEventEmitter = emitter;
  return () => {
    if (rendererEventEmitter === emitter) rendererEventEmitter = null;
  };
}

export function emitRendererEvent(channel: string, payload: unknown): void {
  rendererEventEmitter?.(channel, payload);
}
