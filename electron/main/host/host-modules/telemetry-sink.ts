 















import { createMainTelemetrySink, type NinIDETelemetrySink } from "../pi-telemetry-bridge";
import { createStdoutSpanExporter } from "../pi-telemetry-span-tree";

 
 
 

let hasRendererEventEmitter: () => boolean = () => false;
let emitRendererEventImpl: (channel: string, payload: unknown) => void = () => undefined;

 
 
 

export interface InstallTelemetrySinkDeps {
   
  hasRendererEventEmitter: () => boolean;
   
  emitRendererEvent: (channel: string, payload: unknown) => void;
}

export function installTelemetrySink(deps: InstallTelemetrySinkDeps): void {
  if (deps.hasRendererEventEmitter) hasRendererEventEmitter = deps.hasRendererEventEmitter;
  if (deps.emitRendererEvent) emitRendererEventImpl = deps.emitRendererEvent;
}

 
export function __resetTelemetrySinkForTest(): void {
  hasRendererEventEmitter = () => false;
  emitRendererEventImpl = () => undefined;
}

 
 
 

 







export function telemetrySink(): NinIDETelemetrySink | undefined {
  if (!hasRendererEventEmitter()) return undefined;
   
   
   
  const aegisMode = process.env.NINIDE_AEGIS_MODE === "1";
  const inner = createMainTelemetrySink(
    (channel, payload) => emitRendererEventImpl(channel, payload),
    aegisMode ? { aegisMode: true } : {},
  );
   
   
   
   
   
   
  return createStdoutSpanExporter(inner);
}
