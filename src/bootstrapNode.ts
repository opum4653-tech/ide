/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/bootstrap-node.ts for NinIDE.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { appRoot } from "./bootstrapImport";
import { setNLSMessages, type INLSConfiguration } from "./ninide/nls";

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
    nameShort: "NinIDE",
    nameLong: "NinIDE",
    applicationName: "ninide",
    dataFolderName: ".ninide",
  };
  return cachedProduct;
}

export function configurePortable(): { portableDataPath?: string; isPortable: boolean } {
  const portableEnv = process.env.NINIDE_PORTABLE;
  if (portableEnv && portableEnv.trim().length > 0) {
    return { portableDataPath: resolve(portableEnv), isPortable: true };
  }
  const product = getProductConfiguration();
  const dataDirName = product.dataFolderName ?? ".ninide";
  return { portableDataPath: join(homedir(), dataDirName), isPortable: false };
}

export function resolveNLSConfiguration(locale = "en"): INLSConfiguration {
  const normalized = locale === "en-US" ? "en" : locale;
  const envRaw = process.env.NINIDE_NLS_CONFIG;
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
  process.env.NINIDE_NLS_CONFIG = JSON.stringify(config);
  return config;
}

export function bootstrapNode(processName = "node"): INLSConfiguration {
  configurePortable();
  const nlsConfig = resolveNLSConfiguration(process.env.NINIDE_LOCALE ?? "en");
  setNLSMessages({}, nlsConfig.resolvedLanguage);
  if (!process.env.NINIDE_PROCESS_ROLE) {
    process.env.NINIDE_PROCESS_ROLE = processName;
  }
  return nlsConfig;
}
