/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";

import { ninsorAgentHome } from "../../host/core/hostPaths";

type BridgeEventApi = {
  on: (event: string, handler: (payload: unknown) => unknown) => void;
};

export function createModelBridgeExtension(): ExtensionFactory {
  return (ninsorAgent: ExtensionAPI) => {
    const api = ninsorAgent as unknown as BridgeEventApi;
    if (typeof api.on !== "function") return;

    const stateFile = (): string => `${ninsorAgentHome()}/models.json`;
    const debug = process.env["APP_BRIDGE_DEBUG"] === "1";

    api.on("model_select", (payload: unknown) => {
      if (debug && typeof console !== "undefined") {
        // eslint-disable-next-line no-console
        console.log("[app-pi-model-bridge] model_select", payload);
      }
    });

    api.on("set_model", (payload: unknown) => {
      if (debug && typeof console !== "undefined") {
        // eslint-disable-next-line no-console
        console.log("[app-pi-model-bridge] set_model", payload, { stateFile: stateFile() });
      }
    });

    api.on("before_provider_request", (payload: unknown) => {
      if (debug && typeof console !== "undefined") {
        // eslint-disable-next-line no-console
        console.log("[app-pi-model-bridge] before_provider_request", payload);
      }
    });
  };
}

export const modelBridgeFactory: ExtensionFactory = createModelBridgeExtension();
