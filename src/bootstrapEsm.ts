/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's .
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { bootstrapNode } from "./bootstrapNode";
import { setNLSMessages, type INLSConfiguration } from "./app/nls";

export function initializeNlsFromEnvironment(): INLSConfiguration {
  const config = bootstrapNode("esm");
  setNLSMessages({}, config.resolvedLanguage);
  return config;
}

export async function bootstrapESM(): Promise<INLSConfiguration> {
  return initializeNlsFromEnvironment();
}
