/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { version } from "../../../../../../../../package.json";
import { product } from "@app/product";

export const APP_BRAND_NAME: string = product.nameShort;

export const APP_VERSION: string = product.version || version;

export const APP_DOMAIN: string = product.domain;

export const APP_DATA_FOLDER: string = product.dataFolderName;
