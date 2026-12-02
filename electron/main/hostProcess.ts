/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { app } from "electron";
import { existsSync } from "node:fs";
import { join } from "node:path";

import {
  HostProcess as RuntimeHostProcess,
  type HandshakeResult,
  type ProcessExitHandler,
  type StderrHandler,
  type HostNotificationHandler,
} from "@ninide/host-runtime";

const EXE_SUFFIX = process.platform === "win32" ? ".exe" : "";

function packagedBinaryPath(): string | null {
  const resources = process.resourcesPath;
  if (!resources) return null;
  const candidate = join(resources, `bin/ninide-host-core${EXE_SUFFIX}`);
  return existsSync(candidate) ? candidate : null;
}

export interface ElectronHostProcessOptions {
   
  dataDir?: string;
   
  onStderr?: StderrHandler;
   
  onExit?: ProcessExitHandler;
   
  onNotification?: HostNotificationHandler;
}

export class ElectronHostProcess {
  readonly inner: RuntimeHostProcess;

  constructor(options: ElectronHostProcessOptions = {}) {
    const dataDir = options.dataDir ?? app.getPath("userData");
    const binaryPath = packagedBinaryPath() ?? undefined;
    const stderrHandler: StderrHandler = options.onStderr ?? defaultStderrLogger;

    this.inner = new RuntimeHostProcess({
      binaryPath,
      dataDir,
      onStderr: stderrHandler,
    });

    if (options.onNotification) {
      this.inner.onNotification(options.onNotification);
    }
    if (options.onExit) {
      this.inner.onExit(options.onExit);
    }
  }

  whenReady(): Promise<HandshakeResult> {
    return this.inner.whenReady();
  }

  dispose(): Promise<void> {
    return this.inner.dispose();
  }
}

function defaultStderrLogger(text: string): void {
   
  const trimmed = text.trimEnd();
  const firstLine = trimmed.split("\n", 1)[0] ?? trimmed;
  // eslint-disable-next-line no-console
  console.error(`[ninide-host-core] ${firstLine}`);
}

export function diagnoseHostFailure(err: unknown): { message: string; hint?: string } {
  if (err instanceof Error) {
    const msg = err.message;
    if (msg.includes("ENOENT")) {
      return {
        message: `Failed to spawn ninide-host-core: binary not found.`,
        hint:
          "Run `cargo build --manifest-path crates/Cargo.toml --release -p ninide-host-core` from the repo root, " +
          "or set PI_NINIDE_HOST_BIN to an absolute path. " +
          "Packaged builds should ship the binary at resources/bin/.",
      };
    }
    if (msg.includes("handshake")) {
      return {
        message: `Host-core handshake failed: ${msg}`,
        hint:
          "The Rust sidecar is speaking an older protocol version. " +
          "Rebuild `ninide-host-core` and reinstall dependencies.",
      };
    }
    return { message: msg };
  }
  return { message: String(err) };
}
