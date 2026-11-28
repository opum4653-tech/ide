 

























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
