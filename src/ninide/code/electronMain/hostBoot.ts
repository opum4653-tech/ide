/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app } from "electron";

import { PROTOCOL_VERSION, RpcCallError } from "@ninide/shared-error-codes";
import type { HandshakeResult } from "@ninide/host-runtime";

import { ElectronHostProcess, diagnoseHostFailure } from "./hostProcess";
import { recordHostExit } from "./runtime/hostHealth";

const STARTUP_SLOW_HINT_MS = 30_000;
const STARTUP_STALLED_MS = 180_000;

export interface HostBootOptions {
   
  onSlowHint?: () => void;
   
  onStalled?: () => void;
}

export interface BootedHost {
  host: ElectronHostProcess;
  handshake: HandshakeResult;
}

export async function bootHostCore(options: HostBootOptions = {}): Promise<BootedHost> {
  const host = new ElectronHostProcess({
    dataDir: app.getPath("userData"),

    onExit: (info) => {
      recordHostExit(info);
    },
  });

  const slowHintTimer = setTimeout(() => {
    options.onSlowHint?.();
  }, STARTUP_SLOW_HINT_MS);
  const stalledTimer = setTimeout(() => {
    options.onStalled?.();
  }, STARTUP_STALLED_MS);

  let handshake: HandshakeResult;
  try {
    handshake = await host.whenReady();
  } catch (err) {
    clearTimeout(slowHintTimer);
    clearTimeout(stalledTimer);
    const diagnosis = diagnoseHostFailure(err);

    // eslint-disable-next-line no-console
    console.error(
      `[ninide-boot] host-core boot failed: ${diagnosis.message}` +
        (diagnosis.hint ? ` (${diagnosis.hint})` : ""),
    );
    try {
      const { createMainLogger } = await import("@ninide/logging-main");
      createMainLogger({ serviceName: "ninide-boot" }).error(
        { msg: "host-core boot failed", diagnosis: diagnosis.message, hint: diagnosis.hint ?? null },
      );
    } catch {   }
    throw err instanceof Error ? err : new Error(diagnosis.message);
  }
  clearTimeout(slowHintTimer);
  clearTimeout(stalledTimer);

  if (handshake.protocolVersion !== PROTOCOL_VERSION) {
    await host.dispose();
    throw new RpcCallError(
      `host-core protocol mismatch: host=${handshake.protocolVersion} client=${PROTOCOL_VERSION}`,
      1014,
      "HANDSHAKE_FAILED",
    );
  }

  // eslint-disable-next-line no-console
  console.log(
    `[ninide-boot] host-core ready (protocol=${handshake.protocolVersion} host=${handshake.hostVersion} capabilities=${handshake.capabilities.length})`,
  );
  return { host, handshake };
}
