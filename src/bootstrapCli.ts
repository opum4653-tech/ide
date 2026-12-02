/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/bootstrap-cli.ts for NinIDE.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { bootstrapNode } from "./bootstrapNode";
import type { INLSConfiguration } from "./ninide/nls";

export function bootstrapCli(): INLSConfiguration {
  return bootstrapNode("cli");
}
