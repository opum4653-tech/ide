/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createMainTelemetrySink, type NinIDETelemetrySink } from "../../../pi/piTelemetryBridge";
import { createStdoutSpanExporter } from "../../../pi/piTelemetrySpanTree";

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
