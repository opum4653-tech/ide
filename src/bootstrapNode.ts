/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's .
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { appRoot } from "./bootstrapImport";
import { setNLSMessages, type INLSConfiguration } from "./app/nls";

export interface IProductConfiguration {
  readonly nameShort?: string;
  readonly nameLong?: string;
  readonly applicationName?: string;
  readonly dataFolderName?: string;
  readonly version?: string;
}

let cachedProduct: IProductConfiguration | undefined;

export function getProductConfiguration(): IProductConfiguration {
  if (cachedProduct) return cachedProduct;
  const candidates = [
    join(appRoot, "product.json"),
    join(process.cwd(), "product.json"),
  ];
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue;
    try {
      cachedProduct = JSON.parse(readFileSync(candidate, "utf8")) as IProductConfiguration;
      return cachedProduct;
    } catch {
      // ignore malformed product.json and fall through
    }
  }
  cachedProduct = {
    nameShort: "App",
    nameLong: "App",
    applicationName: "app",
    dataFolderName: ".app",
  };
  return cachedProduct;
}

export function configurePortable(): { portableDataPath?: string; isPortable: boolean } {
  const portableEnv = process.env.APP_PORTABLE;
  if (portableEnv && portableEnv.trim().length > 0) {
    return { portableDataPath: resolve(portableEnv), isPortable: true };
  }
  const product = getProductConfiguration();
  const dataDirName = product.dataFolderName ?? ".app";
  return { portableDataPath: join(homedir(), dataDirName), isPortable: false };
}

export function resolveNLSConfiguration(locale = "en"): INLSConfiguration {
  const normalized = locale === "en-US" ? "en" : locale;
  const envRaw = process.env.APP_NLS_CONFIG;
  if (envRaw) {
    try {
      return JSON.parse(envRaw) as INLSConfiguration;
    } catch {
      // fall back to clean English default config
    }
  }
  const config: INLSConfiguration = {
    userLocale: normalized,
    osLocale: Intl.DateTimeFormat().resolvedOptions().locale || "en-US",
    resolvedLanguage: "en",
    availableLanguages: {},
  };
  process.env.APP_NLS_CONFIG = JSON.stringify(config);
  return config;
}

export function bootstrapNode(processName = "node"): INLSConfiguration {
  // Enable Node.js official V8 bytecode compile cache (Node 22+/Electron 44)
  // to skip repeated JS parse/compile overhead on subsequent launches.
  const enableCache = (nodeModule as { enableCompileCache?: () => unknown }).enableCompileCache;
  if (typeof enableCache === "function") {
    try {
      enableCache();
    } catch {
      // ignore if read-only filesystem or unsupported runtime
    }
  }
  configurePortable();
  const nlsConfig = resolveNLSConfiguration(process.env.APP_LOCALE ?? "en");
  setNLSMessages({}, nlsConfig.resolvedLanguage);
  if (!process.env.APP_PROCESS_ROLE) {
    process.env.APP_PROCESS_ROLE = processName;
  }
  return nlsConfig;
}
