/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Copied from VS Code's src/vs/platform/theme/common/colorRegistry.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

export * from "./colorUtils.js";

// Ensure all platform color contributions register on module load
export * from "./colors/baseColors.js";
export * from "./colors/editorColors.js";
export * from "./colors/inputColors.js";
export * from "./colors/listColors.js";
export * from "./colors/menuColors.js";
export * from "./colors/miscColors.js";
