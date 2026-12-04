/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";

import { piHome } from "../hostModules/core/hostPaths";

type BridgeEventApi = {
  on: (event: string, handler: (payload: unknown) => unknown) => void;
};

export function createModelBridgeExtension(): ExtensionFactory {
  return (pi: ExtensionAPI) => {
    const api = pi as unknown as BridgeEventApi;
    if (typeof api.on !== "function") return;

    const stateFile = (): string => `${piHome()}/models.json`;
    const debug = process.env["NINIDE_BRIDGE_DEBUG"] === "1";

    api.on("model_select", (payload: unknown) => {
      if (debug && typeof console !== "undefined") {
        // eslint-disable-next-line no-console
        console.log("[ninide-pi-model-bridge] model_select", payload);
      }
    });

    api.on("set_model", (payload: unknown) => {
      if (debug && typeof console !== "undefined") {
        // eslint-disable-next-line no-console
        console.log("[ninide-pi-model-bridge] set_model", payload, { stateFile: stateFile() });
      }
    });

    api.on("before_provider_request", (payload: unknown) => {
      if (debug && typeof console !== "undefined") {
        // eslint-disable-next-line no-console
        console.log("[ninide-pi-model-bridge] before_provider_request", payload);
      }
    });
  };
}

export const modelBridgeFactory: ExtensionFactory = createModelBridgeExtension();
