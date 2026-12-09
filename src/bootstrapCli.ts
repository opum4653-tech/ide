/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's .
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { bootstrapNode } from "./bootstrapNode";
import type { INLSConfiguration } from "./app/nls";

export function bootstrapCli(): INLSConfiguration {
  return bootstrapNode("cli");
}
