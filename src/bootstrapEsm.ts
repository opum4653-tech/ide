/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/bootstrap-esm.ts for NinIDE.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { bootstrapNode } from "./bootstrapNode";
import { setNLSMessages, type INLSConfiguration } from "./ninide/nls";

export function initializeNlsFromEnvironment(): INLSConfiguration {
  const config = bootstrapNode("esm");
  setNLSMessages({}, config.resolvedLanguage);
  return config;
}

export async function bootstrapESM(): Promise<INLSConfiguration> {
  return initializeNlsFromEnvironment();
}
