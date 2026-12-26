/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { ExtensionAPI, ExtensionFactory } from "@earendil-works/pi-coding-agent";

import { ninsorAgentHome } from "../../host/core/hostPaths";

interface SessionMetadataMirror {
  version?: number;
  pinned?: string[];
  archived?: string[];
  experts?: Record<string, { expertId: string; expertName: string; avatarLocal?: string }>;
}

const EMPTY_MIRROR: SessionMetadataMirror = { version: 1, pinned: [], archived: [], experts: {} };

type BridgeEventApi = {
  on: (event: string, handler: (payload: unknown) => unknown) => void;
};

export function createSessionMetadataBridgeExtension(): ExtensionFactory {
  return (ninsorAgent: ExtensionAPI) => {
    const api = ninsorAgent as unknown as BridgeEventApi;
    if (typeof api.on !== "function") return;

    const stateFile = (): string => join(ninsorAgentHome(), "app-state.json");

    api.on("session_start", async () => {
      try {
        const raw = await readFile(stateFile(), "utf8");
        const parsed = JSON.parse(raw) as SessionMetadataMirror;

        if (typeof console !== "undefined" && process.env["APP_BRIDGE_DEBUG"] === "1") {
          // eslint-disable-next-line no-console
          console.log("[app-pi-session-metadata] loaded", {
            pinned: parsed.pinned?.length ?? 0,
            archived: parsed.archived?.length ?? 0,
            experts: Object.keys(parsed.experts ?? {}).length,
          });
        }
      } catch {
         
        if (process.env["APP_BRIDGE_DEBUG"] === "1") {
          // eslint-disable-next-line no-console
          console.log("[app-pi-session-metadata] empty mirror");
        }
      }
    });

    api.on("session_shutdown", () => {

      return EMPTY_MIRROR;
    });

    api.on("session_info_changed", (payload: unknown) => {
      if (process.env["APP_BRIDGE_DEBUG"] === "1") {
        // eslint-disable-next-line no-console
        console.log("[app-pi-session-metadata] info-changed", payload);
      }
    });
  };
}

export const sessionMetadataBridgeFactory: ExtensionFactory = createSessionMetadataBridgeExtension();
