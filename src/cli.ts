/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/cli.ts for NinIDE.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { toFileUrl } from "./bootstrapImport";
import { bootstrapCli } from "./bootstrapCli";

export async function runCliEntry(): Promise<void> {
  bootstrapCli();
  const cliEntry = toFileUrl("scripts/cli/ninideCli.ts");
  await import(/* @vite-ignore */ cliEntry);
}
