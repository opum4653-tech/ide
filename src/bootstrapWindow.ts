/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/bootstrap-window.ts for NinIDE.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/ninide/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { getNLSLanguage, setNLSMessages } from "./ninide/nls";

export interface IWindowBootstrapOptions {
  readonly title?: string;
  readonly language?: string;
  readonly messages?: Record<string, string>;
}

export function bootstrapWindow(options: IWindowBootstrapOptions = {}): { language: string } {
  const language = options.language ?? getNLSLanguage() ?? "en";
  setNLSMessages(options.messages ?? {}, language);
  if (typeof document !== "undefined" && options.title && !document.title) {
    document.title = options.title;
  }
  return { language };
}
