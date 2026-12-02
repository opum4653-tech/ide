/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

declare module "cross-spawn" {
  import { ChildProcess } from "node:child_process";

  export interface CrossSpawnOptions {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
    argv0?: string;
    stdio?: Array<"pipe" | "ignore" | "inherit"> | string;
    detached?: boolean;
    uid?: number;
    gid?: number;
    shell?: boolean | string;
    windowsVerbatimArguments?: boolean;
    windowsHide?: boolean;
    maxBuffer?: number;
    killSignal?: string | number;
  }

  function crossSpawn(
    command: string,
    args?: ReadonlyArray<string>,
    options?: CrossSpawnOptions,
  ): ChildProcess;

  export default crossSpawn;
}
